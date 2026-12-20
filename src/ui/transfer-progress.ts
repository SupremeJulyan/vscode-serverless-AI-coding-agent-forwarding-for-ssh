import * as vscode from 'vscode';

type TransferProgress = { message?: string; increment?: number };
let nextTransfer = 0;

function shortPath(value: string): string {
  const characters = [...value.replaceAll('$(', '$（').replace(/[\r\n\t]/g, ' ')];
  if (characters.length <= 36) return characters.join('');
  return `${characters.slice(0, 12).join('')}…${characters.slice(-23).join('')}`;
}

export async function withTransferProgress<T>(
  title: string,
  source: string,
  target: string,
  task: (progress: vscode.Progress<TransferProgress>, token: vscode.CancellationToken) => Promise<T>
): Promise<T> {
  const command = `safs.showTransfer.${++nextTransfer}`;
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
  const cancellation = new vscode.CancellationTokenSource();
  const paths = `${source} → ${target}`;
  let latest: TransferProgress = {};
  let details: { close(): void; progress?: vscode.Progress<TransferProgress> } | undefined;
  let percent = 0;
  status.command = command;
  status.name = title;
  const render = () => {
    const icon = details ? 'chevron-down' : 'chevron-up';
    status.text = [`$(${icon}) ${shortPath(source)} → ${shortPath(target)}`, latest.message].filter(Boolean).join(' · ');
    status.tooltip = [paths, latest.message, details ? '点击收起详情，传输继续' : '点击查看传输详情或取消传输']
      .filter(Boolean).join(' · ');
  };
  const report = (update: TransferProgress) => {
    latest = update;
    percent += update.increment ?? 0;
    render();
    details?.progress?.report(update);
  };
  const registration = vscode.commands.registerCommand(command, async () => {
    if (details) {
      details.close();
      details = undefined;
      render();
      return;
    }
    // Each notification has its own lifetime. Closing one must never cancel
    // the transfer or detach a newer notification during rapid toggles.
    let close!: () => void;
    const hidden = new Promise<void>(resolve => { close = resolve; });
    const session = { close };
    details = session;
    render();
    try {
      await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: `${title} · 点击状态栏收起 · ${paths}`,
        cancellable: true
      }, async (progress, token) => {
        if (details !== session) return;
        details.progress = progress;
        const listener = token.onCancellationRequested(() => {
          if (details === session) cancellation.cancel();
        });
        try {
          progress.report({ message: latest.message, increment: latest.increment === undefined && !percent ? undefined : percent });
          await hidden;
        } finally {
          listener.dispose();
        }
      });
    } finally {
      if (details === session) {
        details = undefined;
        render();
      }
    }
  });
  try {
    report({ message: '0 个文件 · 0 B' });
    status.show();
    return await task({ report }, cancellation.token);
  } finally {
    details?.close();
    details = undefined;
    registration.dispose();
    status.dispose();
    cancellation.dispose();
  }
}
