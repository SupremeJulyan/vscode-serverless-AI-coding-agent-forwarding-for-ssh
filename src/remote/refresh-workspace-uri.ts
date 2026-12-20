import { mountNameFromQuery, remoteFileSystemScheme, sameWorkspaceUriLocation } from '../ssh2/uri';

interface WorkspaceUri {
  scheme: string;
  authority: string;
  path: string;
  query?: string;
}

export async function refreshWorkspaceUri<U extends WorkspaceUri, F extends { uri: U }>(
  folders: readonly F[],
  resolve: (folder: F) => U | undefined,
  reopen: (folder: F, uri: U, options: { forceReuseWindow: true }) => PromiseLike<unknown>,
  refreshMount = false
): Promise<void> {
  for (const folder of folders) {
    if (folder.uri.scheme !== remoteFileSystemScheme) continue;
    const desired = resolve(folder);
    if (!desired) continue;
    const changedMount = refreshMount && mountNameFromQuery(folder.uri.query) !== mountNameFromQuery(desired.query);
    if (!changedMount && sameWorkspaceUriLocation(desired, folder.uri)) continue;
    await reopen(folder, desired, { forceReuseWindow: true });
    return;
  }
}
