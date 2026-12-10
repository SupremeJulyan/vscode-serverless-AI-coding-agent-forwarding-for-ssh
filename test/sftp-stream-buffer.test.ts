import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { Readable } from 'node:stream';
import test from 'node:test';
import { Client, SFTPWrapper } from 'ssh2';
import { Ssh2SftpSession } from '../src/ssh2/sftp-client';

function fixture(size: number) {
  let produced = 0, closes = 0;
  const sftp = {
    open(_path: string, _flags: unknown, done: Function) { done(null, Buffer.from('handle')); },
    read(_handle: Buffer, buffer: Buffer, _offset: number, length: number, position: number, done: Function) {
      setImmediate(() => {
        const bytes = Math.max(0, Math.min(length, size - position));
        produced += bytes;
        buffer.fill(97, 0, bytes);
        done(null, bytes, buffer);
      });
    },
    close(_handle: Buffer, done: Function) { closes++; done(null); }
  } as unknown as SFTPWrapper;
  return {
    session: new Ssh2SftpSession('test', new EventEmitter() as Client, sftp, () => {}),
    produced: () => produced,
    closes: () => closes
  };
}

test('paused SFTP downloads bound read-ahead in bytes rather than buffer objects', async t => {
  const remote = fixture(64 * 1024 * 1024);
  const stream = await remote.session.readFileStream('large-file') as Readable;
  t.after(async () => {
    if (!stream.closed) {
      const closed = once(stream, 'close');
      stream.destroy();
      await closed;
    }
    assert.equal(remote.closes(), 1);
  });
  assert.equal(stream.readableObjectMode, false);
  stream.read(1);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.ok(stream.readableLength <= 1024 * 1024 + 32768, `queued ${stream.readableLength} bytes`);
  assert.ok(remote.produced() <= 2 * 1024 * 1024, `prefetched ${remote.produced()} bytes`);
});

test('byte-mode SFTP streams deliver every byte and close the remote handle', async () => {
  const size = 2 * 1024 * 1024 + 17;
  const remote = fixture(size);
  const stream = await remote.session.readFileStream('fixture') as Readable;
  let received = 0;
  for await (const chunk of stream) {
    assert.equal((chunk as Buffer).every(byte => byte === 97), true);
    received += (chunk as Buffer).length;
  }
  assert.equal(received, size);
  assert.equal(remote.closes(), 1);
});
