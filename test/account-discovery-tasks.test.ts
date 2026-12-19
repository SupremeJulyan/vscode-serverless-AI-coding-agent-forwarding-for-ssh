import assert from 'node:assert/strict';
import test from 'node:test';
import { AccountDiscoveryTasks } from '../src/agent/account-discovery-tasks';

function gate() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

const tick = () => new Promise<void>(resolve => setImmediate(resolve));

test('an SSH handshake spanning several heartbeats does not block or duplicate account discovery', async () => {
  const tasks = new AccountDiscoveryTasks();
  const slow = gate();
  let connections = 0;
  let publications = 0;
  const errors: unknown[] = [];
  for (let i = 0; i < 6; i++) {
    tasks.start('slow', async () => { connections++; await slow.wait; }, e => errors.push(e));
    tasks.start('online', async current => { if (current()) publications++; }, e => errors.push(e));
    await tick();
  }
  assert.equal(connections, 1);
  assert.equal(publications, 6);
  slow.release();
  await tick();
  assert.deepEqual(errors, []);
});

test('disabling and restarting forwarding prevents an old SSH result from superseding its replacement', async () => {
  const tasks = new AccountDiscoveryTasks();
  const first = gate(), second = gate();
  const events: string[] = [];
  const failed = () => events.push('failed');
  tasks.start('account', async current => {
    await first.wait;
    if (current()) events.push('obsolete');
  }, failed);
  tasks.retain(new Set());
  tasks.start('account', async current => {
    await second.wait;
    if (current()) events.push('active');
  }, failed);
  first.release();
  await tick();
  tasks.start('account', async () => { events.push('duplicate'); }, failed);
  second.release();
  await tick();
  assert.deepEqual(events, ['active']);
});

test('a failed account can retry on the next refresh', async () => {
  const tasks = new AccountDiscoveryTasks();
  const events: string[] = [];
  const failed = (error: unknown) => events.push(String(error));
  tasks.start('account', async () => { throw new Error('timeout'); }, failed);
  await tick();
  tasks.start('account', async () => { events.push('ready'); }, failed);
  await tick();
  assert.deepEqual(events, ['Error: timeout', 'ready']);
});
