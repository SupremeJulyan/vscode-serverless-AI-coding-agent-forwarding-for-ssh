import assert from 'node:assert/strict';
import test from 'node:test';
const vscode = require('vscode');

test('transfer details toggle independently of cancellation and resume at the latest progress', async () => {
  const commands = new Map<string, () => Promise<void>>();
  let visible = 0, notifications = 0, disposed = 0;
  const reports: { message?: string; increment?: number }[][] = [];
  const cancels: (() => void)[] = [];
  let listeners = 0;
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
    cancels.push(() => source.cancel());
    const events: typeof reports[number] = [];
    reports.push(events);
    return handler({ report(update: typeof events[number]) { events.push(update); } }, {
      onCancellationRequested(fn: () => void) {
        listeners++;
        const registration = source.token.onCancellationRequested(fn);
        return { dispose() { listeners--; registration.dispose(); } };
      }
    });
  };
  const { withTransferProgress } = require('../src/ui/transfer-progress') as typeof import('../src/ui/transfer-progress');
  for (let i = 0; i < 100; i++) {
    const pending: Promise<void>[] = [];
    const operation = withTransferProgress('QA', '/source', '/target', async (progress, token) => {
      progress.report({ message: '1/4', increment: 25 });
      assert.equal(visible, 1);
      assert.equal(commands.size, 1);
      const toggle = [...commands.values()][0];
      let cancelled = false;
      token.onCancellationRequested(() => { cancelled = true; });
      const before = notifications;
      for (let j = 0; j < 20; j++) pending.push(toggle());
      assert.equal(notifications, before + 10);
      progress.report({ message: '2/4', increment: 25 });
      pending.push(toggle());
      cancels.at(-2)!();
      assert.equal(cancelled, false);
      await Promise.all(pending.slice(0, -1));
      assert.equal(listeners, 1);
      progress.report({ message: '3/4', increment: 25 });
      assert.deepEqual(reports.at(-1), [
        { message: '2/4', increment: 50 },
        { message: '3/4', increment: 25 }
      ]);
      assert.equal(reports.at(-2)!.length, 1);
      if (i % 3 === 0) cancels.at(-1)!();
      assert.equal(cancelled, i % 3 === 0);
      if (i % 2) throw new Error('simulated disconnect');
      return false;
    });
    if (i % 2) await assert.rejects(operation, /simulated disconnect/);
    else assert.equal(await operation, false);
    await Promise.all(pending);
    assert.equal(listeners, 0);
    assert.equal(commands.size, 0);
    assert.equal(visible, 0);
    assert.equal(disposed, i + 1);
  }
});
