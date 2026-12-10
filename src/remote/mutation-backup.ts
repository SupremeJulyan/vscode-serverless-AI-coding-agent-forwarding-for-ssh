export interface MutationBackup {
  snapshotId?: string;
  localBackupPath?: string;
}

/** Keep size probes and both backup mechanisms behind the same operation setting. */
export async function captureMutationBackup(
  enabled: boolean,
  needsLocalBackup: boolean | (() => Promise<boolean>),
  snapshot: () => Promise<MutationBackup>,
  localBackup: () => Promise<MutationBackup>
): Promise<MutationBackup> {
  if (!enabled) return {};
  const large = typeof needsLocalBackup === 'function' ? await needsLocalBackup() : needsLocalBackup;
  return large ? localBackup() : snapshot();
}
