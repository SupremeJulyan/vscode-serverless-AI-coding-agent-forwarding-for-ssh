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
  let details: vscode.Progress<TransferProgress> | undefined;
  let closeDetails: (() => void) | undefined;
  let percent = 0;
  status.command = command;
  status.name = title;
  const report = (update: TransferProgress) => {
    latest = update;
    percent += update.increment ?? 0;
    status.text = [`${shortPath(source)} → ${shortPath(target)}`, update.message].filter(Boolean).join(' · ');
    status.tooltip = [paths, update.message].filter(Boolean).join(' · ');
    details?.report(update);
  };
  const registration = vscode.commands.registerCommand(command, () => {
    if (closeDetails) return;
    const finished = new Promise<void>(resolve => { closeDetails = resolve; });
    return vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification,
      title: `${title} · ${paths}`,
      cancellable: true
    }, async (progress, token) => {
      const listener = token.onCancellationRequested(() => cancellation.cancel());
      details = progress;
      progress.report({ message: latest.message, increment: latest.increment === undefined && !percent ? undefined : percent });
      try {
        await finished;
      } finally {
        details = undefined;
        listener.dispose();
      }
    });
  });
  try {
    report({ message: '0 个文件 · 0 B' });
    status.show();
    return await task({ report }, cancellation.token);
  } finally {
    closeDetails?.();
    registration.dispose();
    status.dispose();
    cancellation.dispose();
  }
}
