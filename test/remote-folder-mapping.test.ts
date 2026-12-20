import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  isWorkspaceUriPath, placeholderPathForRemote, remotePathForUri, workspacePathForRemote, RemoteFolder
} from '../src/ssh2/filesystem-provider';
import { ensureAgentCwdPlaceholder, ensureAgentCwdSubdirectory } from '../src/agent/agent-cwd';

test('mixed workspace preserves remote POSIX paths independently of local Agent directories', () => {
  const root = '/home/share/user/Project #1';
  const folder: RemoteFolder = {
    mountName: 'dev', hostName: 'dev', remoteRoot: '/', mixedRoot: root,
    workspaceRoot: '/c:/Users/Test/.safs/remote_workspace/dev',
    legacyMappings: [{ workspaceRoot: '/c:/old', remoteRoot: root + '/src' }]
  };
  for (const file of [root, root + '/src/测试.txt']) {
    assert.ok(isWorkspaceUriPath(folder, file));
    assert.equal(remotePathForUri(folder, file), file);
    assert.equal(workspacePathForRemote(folder, file), file);
    assert.equal(placeholderPathForRemote(folder, file), folder.workspaceRoot + file);
  }
  for (const file of [root + '-other', root.toLowerCase(), root + '/../other']) {
    assert.equal(isWorkspaceUriPath(folder, file), false);
  }
});

test('port changes migrate a restored placeholder through its remote directory', () => {
  const oldRoot = '/c:/Users/juyan/.safs/remote_workspace/root@127.0.0.1@2223home';
  const newRoot = '/c:/Users/juyan/.safs/remote_workspace/root@127.0.0.1@2222root';
  const folder: RemoteFolder = {
    mountName: 'test(root)', hostName: 'test(root)', remoteRoot: '/', workspaceRoot: newRoot,
    legacyMappings: [{ workspaceRoot: oldRoot, remoteRoot: '/home/user' }]
  };
  const remote = remotePathForUri(folder, oldRoot + '/Project');
  assert.equal(remote, '/home/user/Project');
  // The display root is explicitly selected for the new endpoint.
  folder.displayRoot = newRoot + '/home/user';
  folder.displayRemoteRoot = '/home/user';
  assert.equal(workspacePathForRemote(folder, remote), newRoot + '/home/user/Project');
});

test('Windows placeholder URI casing and leading slash preserve remote paths', () => {
  const folder: RemoteFolder = {
    mountName: 'dev', hostName: 'dev', remoteRoot: '/',
    workspaceRoot: '/C:/Users/Juyan/.safs/remote_workspace/root',
    legacyMappings: [{ workspaceRoot: '/C:/Users/Juyan/.safs/remote_workspace/home', remoteRoot: '/home/user' }]
  };
  for (const prefix of ['/c:/users/juyan', 'C:/Users/Juyan', 'c:\\Users\\juyan']) {
    const uri = `${prefix}/.safs/remote_workspace/home/Project/File.ts`;
    assert.equal(isWorkspaceUriPath(folder, uri), true);
    assert.equal(remotePathForUri(folder, uri), '/home/user/Project/File.ts');
  }
  assert.equal(isWorkspaceUriPath(folder, '/D:/Users/Juyan/.safs/remote_workspace/root/file'), false);
  assert.equal(isWorkspaceUriPath(folder, '/c:/Users/Juyan/.safs/remote_workspace/root-other/file'), false);
  assert.equal(remotePathForUri(folder, '/Home/User/File.ts'), '/Home/User/File.ts');
});

test('root mount maps home and outside-home directories without colliding with restored URIs', async () => {
  const storage = await mkdtemp(path.join(os.tmpdir(), 'safs-root-mapping-'));
  try {
    const root = await ensureAgentCwdPlaceholder('/', storage, 'dev');
    const legacy = await ensureAgentCwdPlaceholder('/home/user', storage, 'dev');
    const folder: RemoteFolder = {
      mountName: 'dev', hostName: 'dev', remoteRoot: '/', defaultRemotePath: '/home/user',
      workspaceRoot: root.localPath.replace(/\\/g, '/'),
      legacyMapping: { workspaceRoot: legacy.localPath.replace(/\\/g, '/'), remoteRoot: '/home/user' }
    };
    for (const remote of ['/home/user', '/data/project', '/etc', '/']) {
      const uriPath = workspacePathForRemote(folder, remote);
      assert.equal(isWorkspaceUriPath(folder, uriPath), true);
      assert.equal(remotePathForUri(folder, uriPath), remote);
      const local = await ensureAgentCwdSubdirectory(root.localPath, '/', remote);
      assert.equal(local.replace(/\\/g, '/'), uriPath);
    }
    const oldTab = `${folder.legacyMapping!.workspaceRoot}/project/file.ts`;
    assert.equal(isWorkspaceUriPath(folder, oldTab), true);
    assert.equal(remotePathForUri(folder, oldTab), '/home/user/project/file.ts');
    assert.equal(isWorkspaceUriPath(folder, `${folder.workspaceRoot}-other/file`), false);
    assert.equal(isWorkspaceUriPath(folder, `${folder.workspaceRoot}/../file`), false);
  } finally {
    await rm(storage, { recursive: true, force: true });
  }
});

test('root login does not apply a conflicting home mapping to the root namespace', async () => {
  const storage = await mkdtemp(path.join(os.tmpdir(), 'safs-root-login-'));
  try {
    const root = await ensureAgentCwdPlaceholder('/', storage, 'dev(root)', '127.0.0.1', 'root');
    const home = await ensureAgentCwdPlaceholder('/root', storage, 'dev(root)', '127.0.0.1', 'root');
    assert.notEqual(root.localPath, home.localPath);
    // Covers restored folder metadata as well as current root-folder mapping.
    for (const workspaceRoot of [root.localPath.replace(/\\/g, '/'), '/c:/Users/admin/agent-cwd/7f000001/root/root']) {
      const folder: RemoteFolder = {
        mountName: 'dev(root)', hostName: 'dev(root)', remoteRoot: '/',
        defaultRemotePath: '/root', workspaceRoot,
        legacyMapping: { workspaceRoot, remoteRoot: '/root' }
      };
      for (const remote of ['/', '/root', '/root/project', '/etc']) {
        const uriPath = workspacePathForRemote(folder, remote);
        assert.equal(isWorkspaceUriPath(folder, uriPath), true);
        assert.equal(remotePathForUri(folder, uriPath), remote);
      }
    }
  } finally {
    await rm(storage, { recursive: true, force: true });
  }
});

test('POSIX placeholder mappings preserve quotes, newlines and literal backslashes', () => {
  const folder: RemoteFolder = {
    mountName: 'dev', hostName: 'dev', remoteRoot: '/remote', workspaceRoot: '/local/placeholder'
  };
  const basename = "a ' \" \\ \n.txt";
  assert.equal(remotePathForUri(folder, `/local/placeholder/${basename}`), `/remote/${basename}`);
});
