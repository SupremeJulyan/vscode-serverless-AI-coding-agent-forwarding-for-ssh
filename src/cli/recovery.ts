import { redactSensitiveText } from '../security/redact';

// Guidance describes a corrected next action. Never replay a request automatically.
const remedies: [RegExp, string, string][] = [
  [/local SAFS router request failed|IPC request failed/i, 'IPC_ERROR', 'Check VS Code and the local forwarding endpoint. Verify the original workspace before resuming.'],
  [/outside workspaceRoot|escapes workspaceRoot|outside-workspace/i, 'POLICY_DENIED', 'Keep the operation inside the authorized workspace. Do not bypass policy.'],
  [/audit record|may have completed/i, 'OUTCOME_UNKNOWN', 'Inspect the destination and audit state before continuing. Do not replay a mutation.'],
  [/output expired|unknown output/i, 'OUTPUT_UNAVAILABLE', 'Check the output ID and original workspace. Inspect existing results instead of rerunning a mutation.'],
  [/oldText|file has changed|content changed|path changed|version mismatch|conflict/i, 'EDIT_CONFLICT', 'Read the latest file and rebase the edit using unique exact oldText including surrounding lines. Preserve concurrent changes.'],
  [/blank writes|allowEmpty|allow-empty/i, 'EMPTY_WRITE', 'Use edit for partial changes. Only set allowEmpty when explicitly clearing the entire file.'],
  [/binary content|not lossless/i, 'BINARY_FILE', 'Use download for binary data. Avoid text replacement.'],
  [/already exists|EEXIST/i, 'TARGET_EXISTS', 'Inspect the destination for prior progress. Choose an unused path or reconcile existing content before continuing.'],
  [/symbolic.link|hard.link|symlink/i, 'LINK_RESTRICTED', 'Inspect the link and select an authorized regular path inside the workspace. Do not bypass link checks.'],
  [/not a directory|ENOTDIR|existing directory|EISDIR|is a directory/i, 'PATH_TYPE', 'List the parent and check file versus directory arguments. Use --recursive for directories where supported.'],
  [/no such file|NoSuchFile|ENOENT|does not exist|cannot resolve remote read path/i, 'PATH_UNRESOLVED', 'List the parent and verify spelling, case and local versus remote paths. Create missing parents only when intended.'],
  [/permission denied|EACCES|EPERM|read.only file/i, 'PERMISSION_DENIED', 'Check ownership and access. Use an authorized destination or request access.'],
  [/workspace.*(identity|unavailable|connected|binding|match)|expired workspace|--id|multiple sessions|binding changed/i, 'WORKSPACE_UNAVAILABLE', 'Check the bound directory and safs workspaces. Reconnect the original target in VS Code. Never substitute another workspace.'],
  [/timeout|timed out|aborted|connection|ECONN|socket|IPC|forwarding|转发正在重建/i, 'CONNECTION_ERROR', 'Check the original session and reconnect if needed. Inspect remote state before resuming interrupted work.'],
  [/cursor|offset exceeds/i, 'INVALID_POSITION', 'Refresh the listing or file metadata and use the returned nextCursor or nextOffset.'],
  [/too large|exceed|byte budget|size limit|MiB/i, 'SIZE_LIMIT', 'Reduce the request size. Use paginated reads or binary transfer for large files. Never split a replacement into repeated overwrites.'],
  [/transfer|copy chunk|copy entry/i, 'TRANSFER_ERROR', 'Compare source and destination sizes and list partial files. Resume only missing work.'],
  [/json|unexpected token|unexpected end/i, 'INVALID_INPUT', 'Check JSON syntax and required fields. Use --json-file for complex JSON where supported.'],
  [/option|argument|expected |required|must |choose |unsupported|invalid |use --|only valid/i, 'INVALID_ARGUMENT', 'Check safs COMMAND --help for the failing command. Correct the indicated argument. For complex shell quoting use exec --file SCRIPT.'],
];

export function failure(message: string, code?: string) {
  const rule = remedies.find(([pattern]) => pattern.test(message));
  const policy = code === 'POLICY_DENIED' || code === 'DENIED' || code === 'WORKSPACE_BOUNDARY_VIOLATION' || rule?.[1] === 'POLICY_DENIED';
  const hint = policy
    ? 'Respect the restriction. Check the workspace boundary and continue with permitted operations only.'
    : rule?.[2] ?? 'Check the failing input and current workspace state using read-only commands. Continue independent work and correct only the failed step.';
  return {
    status: 'error',
    code: code || rule?.[1] || 'SAFS_ERROR',
    message: redactSensitiveText(message),
    commandExecuted: null,
    retryable: policy ? false : null,
    hint,
    nextAction: policy ? 'Do not bypass policy.' : 'Check for partial changes before retrying. Do not repeat completed steps.'
  };
}

export function guideResult(result: Record<string, unknown> | null): void {
  if (!result) return;
  if (Array.isArray(result.results)) {
    if (typeof result.failedIndex === 'number')
      result.hint = 'Inspect failedIndex and notRun. Keep successful results, check partial changes, then submit only corrected and unrun items.';
    for (const entry of result.results) {
      if (entry && typeof entry === 'object') guideResult(entry.ok === false && entry.result ? entry.result : entry);
    }
  }
  if (result.status === 'error' || result.code) {
    if (!result.hint) {
      const details = failure(String(result.message ?? result.code ?? 'Request failed'), String(result.code ?? ''));
      Object.assign(result, { ...details, ...result, message: details.message });
    }
  } else if (result.status === 'no_matches') {
    result.hint = 'Check the search root, case and pattern. Broaden the query within the authorized scope.';
  } else if (typeof result.outputId === 'string' && result.truncated) {
    result.hint = 'Use safs output with outputId and stdoutNextOffset or stderrNextOffset to continue captured output.';
  } else if (result.completionKnown === false || result.exitCode === null ||
      (typeof result.exitCode === 'number' && result.exitCode !== 0)) {
    result.hint = result.completionKnown === false || result.exitCode === null
      ? 'Completion unknown. Inspect running processes and outputs before continuing.'
      : result.exitCode === 127 ? 'Check the executable, PATH and loaded modules in the remote shell.'
      : 'Inspect stderr, stdout and any partial changes. Correct the failing step before continuing.';
  }
}
