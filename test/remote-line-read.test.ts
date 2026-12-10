import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { readTextWithLineLookup } from '../src/remote/remote-line-read';
import { readTextRange } from '../src/remote/remote-read';

const execute = promisify(execFile);
const run = async (command: string) => {
  try {
    const result = await execute('sh', ['-c', command]);
    return { ...result, exitCode: 0 };
  } catch (error) {
    const result = error as { code: number; stdout: string; stderr: string };
    return { exitCode: result.code, stdout: result.stdout, stderr: result.stderr };
  }
};

test('remote line selection matches byte reader without SFTP scan round trips', { skip: process.platform === 'win32' }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'safs-line-read-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  // Quoting must preserve shell metacharacters and embedded newlines in paths.
  const path = join(directory, "quoted ' $(touch unwanted)\nfile.txt");
  const data = Buffer.from(('中文 abcdefghijklmnopqrstuvwxyz\r\n').repeat(180000) + '末尾');
  await writeFile(path, data);
  for (const selection of [
    { startLine: 140001, lineCount: 3 }, { startLine: 180001 },
    { startLine: 180002 }, { startLine: 2, length: 4 },
    { startLine: 2, lineCount: 100000, length: 65536 }
  ]) {
    const input = { path, ...selection };
    const expected = await readTextRange(data.length, async (offset, length) => data.subarray(offset, offset + length), input);
    let commands = 0;
    const actual = await readTextWithLineLookup(data.length,
      async () => { throw new Error('Unexpected SFTP read: window must come from one remote command'); },
      input, async command => { commands++; return run(command); });
    assert.deepEqual(actual, expected);
    assert.equal(commands, 1);
  }
});

test('empty files, first line and non-line selections retain bounded reads', async () => {
  for (const input of [{ startLine: 1 }, { head: 2 }, { tail: 2 }, { offset: 0 }]) {
    const actual = await readTextWithLineLookup(0, async () => Buffer.alloc(0), { path: 'empty', ...input },
      async () => { throw new Error('Unexpected command'); });
    assert.equal(actual.content, '');
  }
});

test('missing Python falls back to SFTP and invalid requests never execute commands', async () => {
  const data = Buffer.from('a\nb\nc\n');
  const read = async (offset: number, length: number) => data.subarray(offset, offset + length);
  const input = { path: 'test', startLine: 3, lineCount: 1 };
  assert.deepEqual(await readTextWithLineLookup(data.length, read, input,
    async () => ({ exitCode: 127, stdout: '', stderr: '' })),
  await readTextRange(data.length, read, input));
  for (const input of [{ startLine: 0 }, { startLine: 2, length: 65537 }, { startLine: 2, tail: 1 }]) {
    await assert.rejects(readTextWithLineLookup(data.length, read, { path: 'test', ...input },
      async () => { assert.fail('Invalid options executed a command'); }));
  }
});

test('remote lookup rejects errors, truncation and invalid windows', async () => {
  for (const result of [
    { exitCode: 1, stdout: '', stderr: 'lookup failed' },
    { exitCode: 0, stdout: '{}', stderr: '', truncated: true },
    ...[{ offset: -1, data: '' }, { offset: 11, data: '' }, { offset: 0, data: '???' },
      { offset: 0, data: 'YQ==' }].map(value => ({ exitCode: 0, stdout: JSON.stringify(value), stderr: '' }))
  ]) {
    await assert.rejects(readTextWithLineLookup(10, async () => { assert.fail('Unexpected SFTP read'); },
      { path: 'test', startLine: 2 }, async () => result));
  }
});

test('remote line lookup preserves 16 MiB scan limit and detects file size changes', { skip: process.platform === 'win32' }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'safs-line-limit-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'fixture');
  const data = Buffer.alloc(17 * 1024 * 1024, 97);
  await writeFile(path, data);
  const read = async () => { throw new Error('Unexpected SFTP read'); };
  await assert.rejects(readTextWithLineLookup(data.length, read, { path, startLine: 2 }, run), /exceeded 16 MiB/);
  await assert.rejects(readTextWithLineLookup(data.length - 1, read, { path, startLine: 2 }, run), /File changed/);
});
