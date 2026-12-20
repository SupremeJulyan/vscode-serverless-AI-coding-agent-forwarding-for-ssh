import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import test, { type TestContext } from 'node:test';
import { isManagedWorkspace, prepareMixedWorkspace, recoverMixedMount } from '../src/remote/mixed-workspace';
import { agentCwdDirectoryName } from '../src/agent/agent-cwd';

async function fixture(t: TestContext) {
  const base = await mkdtemp(path.join(tmpdir(), 'safs-mixed-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const localRoot = path.join(base, 'QA Agent');
  await mkdir(localRoot);
  return {
    storage: path.join(base, 'storage'), localRoot, remotePath: '/root/项目 #1',
    remoteUri: 'safs://qa-root/root/%E9%A1%B9%E7%9B%AE%20%231?mount%3Dqa%28root%29%26hostLabel%3D1', mount: 'qa(root)'
  };
}

test('mixed workspace opens the local placeholder first and hides only its contents', async t => {
  const input = await fixture(t);
  const file = await prepareMixedWorkspace(input);
  assert.ok(isManagedWorkspace(input.storage, file));
  assert.equal(path.basename(file), '项目_1 [qa_root].code-workspace');
  assert.ok(isManagedWorkspace(input.storage, path.join(input.storage, 'mixed-workspaces', 'old-' + '0'.repeat(24) + '.code-workspace')));
  assert.ok(!isManagedWorkspace(input.storage, path.join(input.localRoot, path.basename(file))));
  assert.ok(!isManagedWorkspace(input.storage, path.join(path.dirname(file), 'custom.code-workspace')));
  const data = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(data, { folders: [
    { name: '项目 #1 · SAFS Agent', path: input.localRoot },
    { name: '/root/项目 #1 [qa(root)]', uri: input.remoteUri }
  ] });
  const settings = path.join(input.localRoot, '.vscode', 'settings.json');
  assert.deepEqual(JSON.parse(await readFile(settings, 'utf8')), { 'files.exclude': { '**/*': true } });
});

test('concurrent opens publish one complete workspace per remote identity', async t => {
  const input = await fixture(t);
  const files = await Promise.all(Array.from({ length: 80 }, (_, i) => prepareMixedWorkspace({
    ...input, remoteUri: input.remoteUri.replace('qa-root', 'qa-' + (i % 4))
  })));
  assert.equal(new Set(files).size, 4);
  for (const [i, file] of files.entries()) {
    const data = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(data.folders[1].uri, input.remoteUri.replace('qa-root', 'qa-' + (i % 4)));
  }
  assert.equal((await readdir(path.dirname(path.dirname(files[0])))).length, 4);
  const localRoot = path.join(input.storage, 'different-port');
  await mkdir(localRoot);
  const other = await prepareMixedWorkspace({ ...input, localRoot });
  assert.notEqual(other, await prepareMixedWorkspace(input));
  assert.deepEqual(await readdir(path.join(input.localRoot, '.vscode')), ['settings.json']);
});

test('preserves existing folder and workspace settings and rejects a changed target', async t => {
  const input = await fixture(t);
  const file = await prepareMixedWorkspace(input);
  const settings = path.join(input.localRoot, '.vscode', 'settings.json');
  const custom = '// personal settings\n{"editor.fontSize": 16,}';
  await writeFile(settings, custom);
  const saved = JSON.parse(await readFile(file, 'utf8'));
  const text = '// custom\n' + JSON.stringify({ ...saved, settings: { 'editor.tabSize': 8 } });
  await writeFile(file, text);
  assert.equal(await prepareMixedWorkspace(input), file);
  assert.equal(await readFile(file, 'utf8'), text);
  assert.equal(await readFile(settings, 'utf8'), custom);
  await writeFile(file, '{"folders":[]}');
  await assert.rejects(prepareMixedWorkspace(input), /混合工作区/);
  assert.equal(await readFile(file, 'utf8'), '{"folders":[]}');
});

test('does not follow a redirected local settings directory', async t => {
  const input = await fixture(t);
  await mkdir(input.storage);
  await symlink(input.storage, path.join(input.localRoot, '.vscode'), 'junction');
  await assert.rejects(prepareMixedWorkspace(input), /普通目录/);
  assert.deepEqual(await readdir(input.storage), []);
});

test('cold restore after a rename requires a verified placeholder and one exact endpoint', async t => {
  const input = await fixture(t);
  const host = { name: 'new', ip: '127.0.0.1', user: 'alice', port: 2222 };
  const mount = { name: 'new(alice)', host: host.name, remote_path: '.' };
  const config = { hosts: [host], mounts: [mount] };
  const root = path.join(input.localRoot, agentCwdDirectoryName(host.ip, host.port, host.user, '/work'));
  await mkdir(root);
  assert.equal(await recoverMixedMount(root, config), undefined);
  const marker = path.join(root, '.safs-placeholder.json');
  const record = { host: host.ip, user: host.user, port: host.port, remoteRoot: '/work' };
  await writeFile(marker, JSON.stringify(record));
  assert.equal(await recoverMixedMount(root, config), mount.name);
  for (const change of [{ port: 22 }, { user: 'bob' }, { ip: '127.0.0.2' }]) {
    assert.equal(await recoverMixedMount(root, { ...config, hosts: [{ ...host, ...change }] }), undefined);
  }
  assert.equal(await recoverMixedMount(root, { ...config, mounts: [mount, { ...mount, name: 'other' }] }), undefined);
  await writeFile(marker, JSON.stringify({ ...record, remoteRoot: '/elsewhere' }));
  assert.equal(await recoverMixedMount(root, config), undefined);
});
