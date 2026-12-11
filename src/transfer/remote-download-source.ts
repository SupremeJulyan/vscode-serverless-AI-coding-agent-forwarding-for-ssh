import * as path from 'node:path';
import { SftpFileStat } from '../ssh2/session';

/** Downloads are read-only on the remote host and may address paths outside the workspace. */
export async function resolveDownloadSource(
  workspaceRoot: string, source: string,
  statResolved: (remotePath: string) => Promise<{ path: string; stat: SftpFileStat }>
) {
  const requestedPath = path.posix.resolve(workspaceRoot, source);
  const resolved = await statResolved(requestedPath);
  if (resolved.stat.type !== 'file' && resolved.stat.type !== 'directory') {
    throw new Error(`Download source must be a regular file or directory: ${source}`);
  }
  // Keep the user-selected name when an explicit source is a symbolic link.
  const name = path.posix.basename(requestedPath) || 'root';
  if (path.basename(name) !== name) {
    throw new Error('The remote name cannot be used as a local filename.');
  }
  return { requestedPath, remotePath: resolved.path, name, stat: resolved.stat };
}
