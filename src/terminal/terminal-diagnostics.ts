const sshConnectionDropPatterns = [
  /connection lost before handshake/i,
  /timed out while waiting for handshake/i,
  /\b(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH)\b/i,
  /connection reset by peer/i,
  /connection (?:closed|terminated) (?:by remote|remotely)/i,
  /connection unexpectedly closed/i,
  /broken pipe/i,
  /kex_exchange_identification.*closed/i,
  /connection (?:refused|timed out)/i,
  /no route to host/i,
  /network is unreachable/i
];

/** Errors that are safe to retry because authentication has not permanently failed. */
export function isTransientTerminalConnectionFailure(
  value: string, shellClosedWithoutStatus = false
): boolean {
  // ssh2 may emit only close when the TCP connection disappears.
  if (shellClosedWithoutStatus) return true;
  return sshConnectionDropPatterns.some((pattern) => pattern.test(value));
}

/** Remote cwd/login permission failures are deterministic and must not retry. */
export function isRemoteDirectoryPermissionDenied(value: string): boolean {
  return /(?:permission denied|access denied|could not chdir|can't cd|cannot cd|拒绝访问|权限不足)/i
    .test(value);
}

export function shouldRecoverTerminalExit(input: {
  processExit: boolean;
  exitCode: number | undefined;
  cleanExit: boolean;
  autoReconnect: boolean;
  diagnosticText: string;
}): boolean {
  if (!input.processExit) return false;
  // VS Code reports a remote shell's exit-status as a Process exit. Some HPC
  // gateways use exit 0 both for an explicit `exit` and for server-side idle
  // session expiry, so neither the code nor the shell close signal can distinguish
  // them. When the user explicitly enables automatic reconnect, Process exit
  // is the requested policy; closing the terminal tab/window has another
  // TerminalExitReason and is filtered above.
  if (input.autoReconnect) return true;
  if (input.cleanExit) return false;
  return input.exitCode !== 0
    || isTransientTerminalConnectionFailure(input.diagnosticText);
}

export function nextAutoReconnectAttempt(
  previousAttempts: number, terminalLifetimeMs: number, stableLifetimeMs: number
): number {
  return terminalLifetimeMs >= stableLifetimeMs ? 1 : previousAttempts + 1;
}

/** Give gateways time to release the previous SSH session before reconnecting. */
export function terminalReconnectDelayMs(attempt: number): number {
  const normalized = Math.max(1, Math.floor(attempt));
  return Math.min(1_000 * 2 ** (normalized - 1), 4_000);
}

const ansiPattern = /[\u001b\u009b][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[-a-zA-Z\d\/#&.:=?%@~_]+)*)?\u0007)|(?:(?:\d{1,4}(?:;\d{0,4})*)?[\dA-PR-TZcf-nq-uy=><~]))/g;

/** Windows PowerShell 5 may write redirected native stderr as UTF-16LE. */
export function decodeTerminalDiagnostic(value: Uint8Array): string {
  const buffer = Buffer.from(value);
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString('utf16le');
  }
  const sample = buffer.subarray(0, Math.min(buffer.length, 200));
  const oddNulls = [...sample].filter((byte, index) => index % 2 === 1 && byte === 0).length;
  if (sample.length >= 4 && oddNulls >= Math.floor(sample.length / 4)) {
    return buffer.toString('utf16le');
  }
  return buffer.toString('utf8');
}

/** Keep terminal diagnostics readable and safe for a line-oriented output channel. */
export function cleanTerminalDiagnostic(value: string, maxLength = 64 * 1024): {
  text: string; truncated: boolean;
} {
  const cleaned = value.replace(ansiPattern, '').replace(/\r/g, '').trim();
  if (cleaned.length <= maxLength) return { text: cleaned, truncated: false };
  return { text: cleaned.slice(-maxLength), truncated: true };
}
