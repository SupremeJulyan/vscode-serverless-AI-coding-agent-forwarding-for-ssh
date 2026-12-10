import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Client, SFTPWrapper } from 'ssh2';
import { Ssh2SftpSession } from '../src/ssh2/sftp-client';
import { readTextRange } from '../src/remote/remote-read';

function session() {
  // Real streams enforce the same inclusive start/end contract as ssh2.
  const sftp = { createReadStream } as unknown as SFTPWrapper;
  return new Ssh2SftpSession('test', new EventEmitter() as Client, sftp, () => {});
}

test('SFTP text reads handle empty files and EOF across selection modes', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'safs-read-eof-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const sftp = session();
  for (const content of ['', 'a\nb\n', '中文\n']) {
    const file = join(directory, 'fixture.txt');
    await writeFile(file, content);
    const size = Buffer.byteLength(content);
    for (const selection of content === ''
      ? [{}, { head: 1 }, { tail: 1 }, { startLine: 1 }]
      : [{ offset: size }, { offset: size + 1 }, { startLine: 10 }]) {
      const result = await readTextRange(size,
        (offset, length) => sftp.readFileRange(file, offset, length),
        { path: file, ...selection });
      assert.equal(result.content, '');
      assert.equal(result.bytes, 0);
      assert.equal(result.truncated, false);
    }
  }
});

test('zero-length SFTP reads skip opening the file and honor cancellation', async () => {
  const sftp = session();
  assert.equal((await sftp.readFileRange('/nonexistent', 0, 0)).length, 0);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(sftp.readFileRange('/nonexistent', 0, 0, controller.signal),
    { name: 'AbortError' });
});

test('nonempty SFTP ranges retain inclusive stream boundaries', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'safs-read-range-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'fixture.txt');
  await writeFile(file, 'abcdef');
  assert.equal(Buffer.from(await session().readFileRange(file, 2, 3)).toString(), 'cde');
});
