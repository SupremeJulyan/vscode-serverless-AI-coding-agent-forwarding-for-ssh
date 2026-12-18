import * as vscode from 'vscode';
import { homedir } from 'node:os';
import { remoteFileSystemScheme } from '../ssh2/uri';

const uriListMime = 'text/uri-list';
const resourcesMime = 'application/vnd.code.resources';
const codexAttachCommand = 'chatgpt.addFileToThread';
const viewId = 'safs.codexFileDrop';
const attachCommand = 'safs.attachFileToCodex';
const pickLocalCommand = 'safs.pickLocalFilesForCodex';

async function droppedResources(transfer: vscode.DataTransfer): Promise<vscode.Uri[]> {
  const uriList = await transfer.get(uriListMime)?.asString();
  let values = uriList?.split(/\r?\n/).map(line => line.trim())
    .filter(line => line && !line.startsWith('#')) ?? [];
  if (!values.some(value => value.startsWith(`${remoteFileSystemScheme}:`))) {
    const resources = await transfer.get(resourcesMime)?.asString();
    if (resources) {
      const parsed: unknown = JSON.parse(resources);
      if (Array.isArray(parsed)) values = parsed.filter((value): value is string => typeof value === 'string');
    }
  }
  return values.flatMap(value => {
    try {
      const uri = vscode.Uri.parse(value, true);
      return uri.scheme === remoteFileSystemScheme ? [uri] : [];
    } catch {
      return [];
    }
  });
}

export function registerCodexFileDrop(
  context: vscode.ExtensionContext,
  stage: (uri: vscode.Uri) => Promise<vscode.Uri | undefined>,
  guard: (task: () => Promise<void>) => Promise<unknown>
): vscode.TreeDragAndDropController<vscode.TreeItem> {
  const attach = async (resources: vscode.Uri[]) => {
    const files = new Map(resources.filter(uri => uri.scheme === remoteFileSystemScheme || uri.scheme === 'file')
      .map(uri => [uri.toString(), uri]));
    if (!files.size) return;
    await vscode.extensions.getExtension('openai.chatgpt')?.activate();
    if (!(await vscode.commands.getCommands(true)).includes(codexAttachCommand)) {
      throw new Error('请先安装并启用 VS Code 的 Codex 扩展。');
    }
    const failures: unknown[] = [];
    for (const uri of files.values()) {
      try {
        const file = uri.scheme === 'file' ? uri : await stage(uri);
        if (!file) return;
        await vscode.commands.executeCommand(codexAttachCommand, file);
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length) throw failures[0];
  };
  const target = new vscode.TreeItem('拖动远程文件到这里');
  target.iconPath = new vscode.ThemeIcon('file-add');
  target.tooltip = '将远程文件的本地副本添加到当前 Codex 对话';
  const pickLocalLabel = '从本机选择文件…';
  const pickLocal = new vscode.TreeItem(pickLocalLabel);
  pickLocal.iconPath = new vscode.ThemeIcon('folder-opened');
  pickLocal.command = { command: pickLocalCommand, title: pickLocalLabel };
  const controller: vscode.TreeDragAndDropController<vscode.TreeItem> = {
    dragMimeTypes: [],
    dropMimeTypes: [uriListMime, resourcesMime],
    handleDrop: async (_target, transfer) => {
      await guard(async () => attach(await droppedResources(transfer)));
    }
  };
  context.subscriptions.push(
    vscode.window.createTreeView(viewId, {
      treeDataProvider: {
        getChildren: element => element ? [] : [pickLocal, target],
        getTreeItem: item => item
      },
      dragAndDropController: controller
    }),
    vscode.commands.registerCommand(attachCommand, (primary?: vscode.Uri, selection?: vscode.Uri[]) =>
      guard(() => attach(selection?.length ? selection : primary ? [primary] : []))),
    vscode.commands.registerCommand(pickLocalCommand, () => guard(async () => {
      const files = await vscode.window.showOpenDialog({
        title: '选择要添加到 Codex 的本地文件',
        defaultUri: vscode.Uri.file(homedir()),
        canSelectFiles: true,
        canSelectFolders: false,
        canSelectMany: true
      });
      if (files) await attach(files.filter(uri => uri.scheme === 'file'));
    }))
  );
  return controller;
}
