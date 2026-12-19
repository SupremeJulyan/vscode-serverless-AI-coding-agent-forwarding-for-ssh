import assert from 'node:assert/strict';
import test from 'node:test';
const vscode = require('vscode');

test('repeated transfer status clicks open one cancellable notification and release resources', async () => {
  const commands = new Map<string, () => Promise<void>>();
  let visible = 0, notifications = 0, disposed = 0;
  let cancel: () => void;
  class Cancellation {
    private readonly event = new vscode.EventEmitter();
    readonly token = { onCancellationRequested: this.event.event };
    cancel() { this.event.fire(); }
    dispose() { disposed++; }
  }
  Object.assign(vscode, {
    StatusBarAlignment: { Left: 1 }, CancellationTokenSource: Cancellation,
    commands: {
      registerCommand(name: string, fn: () => Promise<void>) {
        commands.set(name, fn);
        return { dispose: () => commands.delete(name) };
      }
    }
  });
  vscode.window.createStatusBarItem = () => ({ show() { visible++; }, dispose() { visible--; } });
  vscode.window.withProgress = (options: any, handler: Function) => {
    assert.equal(options.cancellable, true);
    notifications++;
    const source = new Cancellation();
    cancel = () => source.cancel();
    return handler({ report() {} }, source.token);
  };
  const { withTransferProgress } = require('../src/ui/transfer-progress') as typeof import('../src/ui/transfer-progress');
  for (let i = 0; i < 100; i++) {
    const pending: Promise<void>[] = [];
    const operation = withTransferProgress('QA', '/source', '/target', async (progress, token) => {
      progress.report({ message: '1/2', increment: 50 });
      assert.equal(visible, 1);
      assert.equal(commands.size, 1);
      const open = [...commands.values()][0];
      for (let j = 0; j < 20; j++) pending.push(open());
      assert.equal(notifications, i + 1);
      let cancelled = false;
      token.onCancellationRequested(() => { cancelled = true; });
      cancel();
      assert.equal(cancelled, true);
      if (i % 2) throw new Error('simulated disconnect');
      return false;
    });
    if (i % 2) await assert.rejects(operation, /simulated disconnect/);
    else assert.equal(await operation, false);
    await Promise.all(pending);
    assert.equal(commands.size, 0);
    assert.equal(visible, 0);
    assert.equal(disposed, i + 1);
  }
});
