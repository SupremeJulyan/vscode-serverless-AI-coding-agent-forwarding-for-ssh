import assert from 'node:assert/strict';
import test from 'node:test';

const vscode = require('vscode');
const commands = new Map<string, Function>();
const attachments: string[] = [];
let selection: URL[] | undefined;
class Uri extends URL {
  get scheme() { return this.protocol.slice(0, -1); }
  static parse(value: string) { return new Uri(value); }
  static file(value: string) { return new Uri('file:///' + value); }
}
Object.assign(vscode, {
  Uri, TreeItem: class {}, ThemeIcon: class {},
  extensions: { getExtension: () => undefined },
  commands: {
    registerCommand: (name: string, fn: Function) => commands.set(name, fn),
    getCommands: async () => ['chatgpt.addFileToThread'],
    executeCommand: async (name: string, uri: Uri) => {
      assert.equal(name, 'chatgpt.addFileToThread');
      attachments.push(uri.toString());
    }
  }
});
vscode.window.createTreeView = () => ({});
vscode.window.showOpenDialog = async () => selection;
const { registerCodexFileDrop } = require('../src/ui/codex-file-drop');
const drop = registerCodexFileDrop({ subscriptions: [] },
  async (uri: Uri) => Uri.file('stage' + uri.pathname), (task: Function) => task());

test('remote drop stages each distinct SAFS resource once and ignores unrelated URIs', async () => {
  attachments.length = 0;
  await drop.handleDrop(undefined, new Map([
    ['text/uri-list', { asString: async () => '# comment\r\nsafs://qa/a\r\nsafs://qa/a\r\nfile:///ignored' }]
  ]));
  assert.deepEqual(attachments, ['file:///stage/a']);
  await drop.handleDrop(undefined, new Map([
    ['application/vnd.code.resources', { asString: async () => JSON.stringify(['safs://qa/b', 'https://ignored']) }]
  ]));
  assert.deepEqual(attachments, ['file:///stage/a', 'file:///stage/b']);
});

test('local attachment picker handles cancellation, multiple files and duplicate selections', async () => {
  attachments.length = 0;
  const pick = commands.get('safs.pickLocalFilesForCodex')!;
  selection = undefined;
  await pick();
  assert.equal(attachments.length, 0);
  selection = ['file:///a', 'file:///b', 'file:///a', 'safs://qa/ignored'].map(Uri.parse);
  await pick();
  assert.deepEqual(attachments, ['file:///a', 'file:///b']);
});
