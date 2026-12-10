import assert from 'node:assert/strict';
import test from 'node:test';
import { captureMutationBackup } from '../src/remote/mutation-backup';

test('disabled backups skip snapshots, local downloads and recursive size probes', async () => {
  for (const size of [false, true, async () => { assert.fail('Scanned directory while disabled'); }]) {
    assert.deepEqual(await captureMutationBackup(false, size,
      async () => { assert.fail('Created snapshot while disabled'); },
      async () => { assert.fail('Downloaded backup while disabled'); }), {});
  }
});

test('enabled backups select snapshots or local backups and return recovery metadata', async () => {
  for (const large of [false, true]) {
    const calls: string[] = [];
    const result = await captureMutationBackup(true, async () => { calls.push('size'); return large; },
      async () => { calls.push('snapshot'); return { snapshotId: 'snapshot' }; },
      async () => { calls.push('local'); return { localBackupPath: '/backup' }; });
    assert.deepEqual(calls, ['size', large ? 'local' : 'snapshot']);
    assert.deepEqual(result, large ? { localBackupPath: '/backup' } : { snapshotId: 'snapshot' });
  }
});

test('backup failures prevent the mutation and switching off then on takes effect per operation', async () => {
  for (const large of [false, true]) {
    const calls: string[] = [];
    const mutate = async (enabled: boolean) => {
      await captureMutationBackup(enabled, large,
        async () => { calls.push('snapshot'); throw new Error('snapshot unavailable'); },
        async () => { calls.push('local'); throw new Error('backup unavailable'); });
      calls.push('mutation');
    };
    await mutate(false);
    await assert.rejects(mutate(true), /unavailable/);
    await mutate(false);
    assert.deepEqual(calls, ['mutation', large ? 'local' : 'snapshot', 'mutation']);
  }
});
