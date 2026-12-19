import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { AgentBackendServer, AgentBackendCallbacks } from '../src/agent/agent-backend';
import { AgentIpcRouter, workspaceIdFor } from '../src/agent/agent-ipc-router';
import { ipcPath, ipcRequest } from '../src/agent/agent-ipc';
import { DiscoveredAgentWorkspace } from '../src/agent/agent-discovery';

test('CLI routes authenticated operations to the window IPC backend', async () => {
  let terminal = false;
  const token = randomUUID();
  const folder = { name: 'demo', workspaceUri: 'safs://demo/root', workspaceRoot: '/root', host: 'demo' };
  const callbacks = {
    toolProfile: () => terminal ? 'terminal' : 'full',
    currentWorkspace: async () => folder,
    read: async (input: { path: string }) => ({ path: input.path, content: 'from remote' }),
    run: async () => ({ stdout: 'ok', stderr: '', exitCode: 0 }),
    runTerminal: async () => ({ stdout: 'terminal', exitCode: 0 })
  } as AgentBackendCallbacks;
  const backend = new AgentBackendServer(token, callbacks);
  await backend.start();
  const record = {
    ...folder, version: 2, instanceId: randomUUID(), processId: process.pid,
    execution: 'remote', mountName: 'demo', focused: true,
    backendSocketPath: backend.socketPath, backendToken: token, updatedAt: new Date().toISOString(),
    updatedAtMs: Date.now(), discoveryFile: ''
  } as DiscoveredAgentWorkspace;
  const routerToken = randomUUID();
  const router = new AgentIpcRouter(ipcPath('router-test-' + randomUUID()), routerToken, { discover: () => [record] });
  try {
    await router.start();
    const response = await ipcRequest<any>(router.socketPath, routerToken, 'cli', {
      name: 'remote_read', arguments: { workspaceId: workspaceIdFor(record), path: 'file' }
    });
    assert.deepEqual(response, { ok: true, result: { path: 'file', content: 'from remote' } });
    await assert.rejects(ipcRequest(backend.socketPath, 'wrong-token', 'operation', {}));
    await assert.rejects(ipcRequest(backend.socketPath, token, 'operation', {}));
    terminal = true;
    await assert.rejects(ipcRequest(backend.socketPath, token, 'operation', {
      operation: 'remote_read', input: { path: 'file' }
    }));
  } finally { await router.stop(); await backend.stop(); }
});

test('CLI keeps concurrent requests for two directories on the same account scoped to their published roots', async () => {
  const scope = new AsyncLocalStorage<string>();
  const callbacks = {
    read: async ({ path }: { path: string }) => {
      await new Promise<void>(resolve => setImmediate(resolve));
      return { content: `${scope.getStore()}/${path}` };
    }
  } as AgentBackendCallbacks;
  const targets = ['/home/demo', '/home/demo/history'].map(workspaceRoot => {
    const token = randomUUID();
    const backend = new AgentBackendServer(token, callbacks, task => scope.run(workspaceRoot, task));
    const record: DiscoveredAgentWorkspace = {
      version: 4, instanceId: randomUUID(), processId: process.pid, mountName: 'demo',
      execution: 'remote', focused: false, background: true, agentInterface: 'cli',
      workspaceUri: `safs://demo${workspaceRoot}`, workspaceRoot, host: 'demo',
      backendSocketPath: backend.socketPath, backendToken: token, updatedAt: new Date().toISOString(),
      updatedAtMs: Date.now(), discoveryFile: ''
    };
    return { backend, record };
  });
  const routerToken = randomUUID();
  const router = new AgentIpcRouter(ipcPath('router-test-' + randomUUID()), routerToken,
    { discover: () => targets.map(target => target.record) });
  try {
    await Promise.all(targets.map(target => target.backend.start()));
    await router.start();
    const result = await Promise.all(targets.map(({ record }) =>
      ipcRequest(router.socketPath, routerToken, 'cli', {
        name: 'remote_read', arguments: { workspaceId: workspaceIdFor(record), path: 'README.md' }
      })));
    assert.deepEqual(result, targets.map(({ record }) => ({
      ok: true, result: { content: `${record.workspaceRoot}/README.md` }
    })));
  } finally {
    await router.stop();
    await Promise.all(targets.map(target => target.backend.stop()));
  }
});

test('CLI keeps the live background ID across window handoff without accepting stale or unrelated IDs', async () => {
  const makeTarget = (name: string) => {
    const token = randomUUID();
    const backend = new AgentBackendServer(token, {
      read: async () => ({ content: name }),
      currentFile: async () => ({ path: name })
    } as AgentBackendCallbacks);
    const record: DiscoveredAgentWorkspace = {
      version: 4, instanceId: randomUUID(), processId: process.pid, mountName: 'demo',
      execution: 'remote', focused: false, agentInterface: 'cli', endpointId: 'endpoint-A',
      workspaceUri: 'safs://demo/history', workspaceRoot: '/history', host: 'demo',
      backendSocketPath: backend.socketPath, backendToken: token, updatedAt: new Date().toISOString(),
      updatedAtMs: Date.now(), discoveryFile: ''
    };
    return { backend, record };
  };
  const owner = makeTarget('background');
  owner.record.background = true;
  const editor = makeTarget('editor');
  const records = [owner.record];
  const token = randomUUID();
  const router = new AgentIpcRouter(ipcPath('handoff-' + randomUUID()), token, { discover: () => records });
  const call = (name: string, workspaceId?: string) =>
    ipcRequest<any>(router.socketPath, token, 'cli', { name, arguments: { workspaceId } });
  const ids = async () => (await call('list_remote_workspaces')).result.workspaces
    .map((workspace: { workspaceId: string }) => workspace.workspaceId);
  try {
    await Promise.all([owner.backend.start(), editor.backend.start(), router.start()]);
    const id = workspaceIdFor(owner.record);
    assert.deepEqual(await ids(), [id]);
    records.unshift(editor.record);
    assert.deepEqual(await ids(), [id]);
    assert.equal((await call('current_remote_file', id)).result.path, 'editor');
    records.shift();
    assert.equal((await call('remote_read', id)).result.content, 'background');
    assert.equal((await call('remote_read', workspaceIdFor(editor.record))).result.code, 'REMOTE_WORKSPACE_NOT_FOUND');
    for (const mismatch of [{ endpointId: 'endpoint-B' }, { terminalCommandOnly: true as const }, { workspaceRoot: '/elsewhere' }]) {
      records.unshift({ ...editor.record, ...mismatch });
      assert.equal((await ids()).length, 2);
      assert.equal((await call('remote_read', id)).result.content, 'background');
      records.shift();
    }
    records[0] = editor.record;
    assert.deepEqual(await ids(), [workspaceIdFor(editor.record)]);
    assert.equal((await call('remote_read', id)).result.code, 'REMOTE_WORKSPACE_NOT_FOUND');
  } finally {
    await Promise.all([router.stop(), owner.backend.stop(), editor.backend.stop()]);
  }
});
