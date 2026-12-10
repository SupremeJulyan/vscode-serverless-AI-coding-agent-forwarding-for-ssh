import { shellQuote } from '../shared/shell-quote';
import { readTextRange, RemoteReadOptions } from './remote-read';

// Scan on the host: one command returns only the selected bounded byte window.
const lineWindowScript = String.raw`
import base64, json, os, sys
path, expected, target, budget = sys.argv[1:]
expected, target, budget = int(expected), int(target), int(budget)
limit = 16 * 1024 * 1024
with open(path, 'rb') as source:
    if os.fstat(source.fileno()).st_size != expected:
        raise RuntimeError('File changed during line lookup.')
    offset, line = 0, 1
    while line < target and offset < expected:
        if offset >= limit:
            raise RuntimeError('Line lookup exceeded 16 MiB; use search or a byte offset.')
        chunk = source.read(min(65536, expected - offset, limit - offset))
        if not chunk:
            raise RuntimeError('File changed during line lookup.')
        count = chunk.count(b'\n')
        if line + count < target:
            offset += len(chunk)
            line += count
            continue
        end = 0
        for _ in range(target - line):
            end = chunk.index(b'\n', end) + 1
        offset += end
        line = target
    source.seek(offset)
    data = source.read(min(budget, expected - offset))
    if os.fstat(source.fileno()).st_size != expected:
        raise RuntimeError('File changed during line lookup.')
print(json.dumps(dict(offset=offset, data=base64.b64encode(data).decode('ascii'))))
`;

export function remoteLineWindowCommand(path: string, fileSize: number, line: number, length: number): string {
  return 'command -v python3 >/dev/null 2>&1 || exit 127\n' +
    ['python3', '-c', lineWindowScript, path, String(fileSize), String(line), String(length)]
      .map(shellQuote).join(' ');
}

type Run = (command: string) => Promise<{
  exitCode: number; stdout: string; stderr: string; truncated?: boolean;
}>;

export async function readTextWithLineLookup(
  fileSize: number, read: (offset: number, length: number) => Promise<Uint8Array>,
  input: RemoteReadOptions, run: Run
) {
  let window: { offset: number; data: Buffer } | undefined;
  return readTextRange(fileSize, (offset, length) => {
    if (window && offset === window.offset && length <= window.data.length) {
      return Promise.resolve(window.data.subarray(0, length));
    }
    return read(offset, length);
  }, input, async line => {
    const length = input.length ?? 8192;
    const result = await run(remoteLineWindowCommand(input.path, fileSize, line, length));
    // Hosts without Python retain the existing SFTP implementation.
    if (result.exitCode === 127) return undefined;
    if (result.exitCode !== 0 || result.truncated) {
      throw new Error(result.stderr || 'Remote line lookup failed.');
    }
    const parsed = JSON.parse(result.stdout) as { offset: number; data: string };
    if (!Number.isSafeInteger(parsed.offset) || parsed.offset < 0 || parsed.offset > fileSize ||
        typeof parsed.data !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(parsed.data)) {
      throw new Error('Invalid remote line lookup response.');
    }
    const data = Buffer.from(parsed.data, 'base64');
    if (data.length !== Math.min(length, fileSize - parsed.offset)) {
      throw new Error('File changed during line lookup.');
    }
    window = { offset: parsed.offset, data };
    return parsed.offset;
  });
}
