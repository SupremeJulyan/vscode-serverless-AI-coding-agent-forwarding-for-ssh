import assert from 'node:assert/strict';
import test from 'node:test';
import { refreshWorkspaceUri } from '../src/remote/refresh-workspace-uri';

test('workspace refresh ignores local and equivalent URIs and reopens a renamed remote folder once', async () => {
  const local = { uri: { scheme: 'file', authority: '', path: '/local', query: '' } };
  const unchanged = { uri: { scheme: 'safs', authority: 'current', path: '/work', query: 'mount%3Dcurrent' } };
  const old = { uri: { ...unchanged.uri, authority: 'old' } };
  const newer = { ...old.uri, authority: 'new' };
  const opened: unknown[][] = [];
  await refreshWorkspaceUri([local, unchanged, old, old], folder => {
    assert.notEqual(folder, local);
    return folder === unchanged ? { ...folder.uri, query: 'mount=current' } : newer;
  }, async (...args) => { opened.push(args); });
  assert.deepEqual(opened, [[old, newer, { forceReuseWindow: true }]]);
});

test('mixed workspace refresh replaces a stale mount once even when the display label is unchanged', async () => {
  const desired = { scheme: 'safs', path: '/project', authority: 'host', query: 'mount=new&hostLabel=1' };
  const reopened: string[] = [];
  for (const query of ['mount=old&hostLabel=1', encodeURIComponent(desired.query), desired.query]) {
    await refreshWorkspaceUri([{ uri: { ...desired, query } }], () => desired, async folder => {
      reopened.push(folder.uri.query);
    }, true);
  }
  assert.deepEqual(reopened, ['mount=old&hostLabel=1']);
});
