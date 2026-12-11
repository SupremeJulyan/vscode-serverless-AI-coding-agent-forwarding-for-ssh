import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readFile, realpath, stat, readdir, lstat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { resolveDownloadSource } from '../src/transfer/remote-download-source';
import { downloadRemoteDirectoryTree } from '../src/transfer/remote-download';
import { writeStreamToFile } from '../src/transfer/stream-file';
import { SftpFileStat, SftpSession } from '../src/ssh2/session';
import { symlinkOrSkip } from './symlink-helper';

const info: SftpFileStat = { type: 'file', size: 1, mtime: 0, ctime: 0 };

test('download source accepts external absolute and parent-relative paths', async () => {
  for (const [input, expected] of [['/shared/data.bin', '/shared/data.bin'],
    ['../data.bin', '/home/user/data.bin'], ['inside.txt', '/home/user/project/inside.txt']]) {
    const result = await resolveDownloadSource('/home/user/project', input, async remotePath => {
      assert.equal(remotePath, expected);
      return { path: remotePath, stat: info };
    });
    assert.equal(result.remotePath, expected);
  }
});

test('download source follows an explicit external symlink and keeps its requested name', async () => {
  const result = await resolveDownloadSource('/workspace', 'alias.bin', async remotePath => {
    assert.equal(remotePath, '/workspace/alias.bin');
    return { path: '/shared/actual.bin', stat: info };
  });
  assert.equal(result.remotePath, '/shared/actual.bin');
  assert.equal(result.name, 'alias.bin');
  const root = await resolveDownloadSource('/workspace', '/', async p => ({ path: p, stat: { ...info, type: 'directory' } }));
  assert.equal(root.name, 'root');
});

test('download source preserves remote missing/permission errors and rejects special files', async () => {
  for (const code of ['ENOENT', 'EACCES']) {
    const error = Object.assign(new Error(code), { code });
    await assert.rejects(resolveDownloadSource('/workspace', '/shared/file', async () => { throw error; }), e => e === error);
  }
  await assert.rejects(resolveDownloadSource('/workspace', '/dev/pipe', async p => ({ path: p, stat: { ...info, type: 'unknown' } })), /regular file or directory/);
});

test('external file and symlinked directory download through the streaming pipeline', { skip: process.platform === 'win32' }, async t => {
  const base = await mkdtemp(path.join(tmpdir(), 'safs-download-outside-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const workspace = path.join(base, 'workspace'), outside = path.join(base, 'outside');
  await Promise.all([mkdir(workspace), mkdir(outside)]);
  const bytes = Buffer.from([0, 1, 255, 10, 65]);
  await writeFile(path.join(outside, 'payload.bin'), bytes);
  await writeFile(path.join(outside, 'empty'), '');
  const alias = path.join(workspace, 'directory-alias');
  if (!await symlinkOrSkip(t, outside, alias)) return;
  if (!await symlinkOrSkip(t, workspace, path.join(outside, 'nested-link'))) return;
  const metadata = async (p: string): Promise<SftpFileStat> => {
    const s = await lstat(p);
    return { type: s.isSymbolicLink() ? 'symbolic-link' : s.isDirectory() ? 'directory' : 'file',
      size: s.size, mtime: s.mtimeMs, ctime: s.ctimeMs, permissions: s.mode & 0o777 };
  };
  const statResolved = async (p: string) => { const canonical = await realpath(p); return { path: canonical, stat: await metadata(canonical) }; };
  const source = await resolveDownloadSource(workspace, '../outside/payload.bin', statResolved);
  const copiedFile = path.join(base, 'copied.bin');
  await writeStreamToFile(createReadStream(source.remotePath), copiedFile);
  assert.deepEqual(await readFile(copiedFile), bytes);
  const directory = await resolveDownloadSource(workspace, 'directory-alias', statResolved);
  const session = {
    stat: metadata,
    readDirectory: async (p: string) => Promise.all((await readdir(p)).map(async name => ({ name, ...await metadata(path.join(p, name)) }))),
    readFileStream: async (p: string) => createReadStream(p)
  } as unknown as SftpSession;
  const localRoot = path.join(base, 'downloads', directory.name);
  const result = await downloadRemoteDirectoryTree({ session, remoteRoot: directory.remotePath, localRoot, concurrency: 2 });
  assert.equal(result.files, 2);
  assert.deepEqual(await readFile(path.join(localRoot, 'payload.bin')), bytes);
  assert.equal((await stat(path.join(localRoot, 'empty'))).size, 0);
  assert.deepEqual((await readdir(localRoot)).sort(), ['empty', 'payload.bin']);
});
