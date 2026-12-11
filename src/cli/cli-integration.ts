import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import { lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';

export function cliConfigPath(storageRoot: string) { return path.join(storageRoot, 'cli-connection.json'); }

export async function writeCliConnection(storageRoot: string, socketPath: string, token: string, timeoutMs = 120_000) {
  await mkdir(storageRoot, { recursive: true });
  await writeCliConnectionFile(cliConfigPath(storageRoot), socketPath, token, timeoutMs);
}

export async function writeCliConnectionFile(target: string, socketPath: string, token: string, timeoutMs = 120_000) {
  await mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify({ version: 2, socketPath, token, timeoutMs }) + '\n', {
      mode: 0o600, flag: 'wx'
    });
    await rename(temporary, target);
  } finally { await unlink(temporary).catch(() => {}); }
}

const begin = '<!-- SAFS CLI BEGIN -->';
const end = '<!-- SAFS CLI END -->';
export async function writePlaceholderGuidance(directory: string, terminalOnly: boolean): Promise<void> {
  const target = path.join(directory, 'AGENTS.md');
  let previous = '';
  try {
    const stat = await lstat(target);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Invalid instruction file: ${target}`);
    previous = await readFile(target, 'utf8');
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const block = `${begin}\n# ARW remote workspace\n\nThis local directory is a startup placeholder, not a project copy or mount.\nRead .awm/workspace.json locally for the remote workspace binding. Run safs from this directory; omit --id for this workspace. Explicit --id overrides the binding. Never change targets automatically.\n${terminalOnly
    ? 'This workspace is in terminal mode. Use safs exec -- COMMAND for all remote operations.'
    : 'Use safs list/read/find-text/find-name for remote inspection, safs edit/write/create_file/create_dir/delete/move/chmod for file changes, and safs exec for builds, tests and Git. For multiline or shell-sensitive writes on Windows, call the installed safs-cli.js beside safs.cmd with Node and a shell-free argument array as described in the safs-cli Skill. Check remote state before retrying an ambiguous write or append. Read applicable remote AGENTS.md instructions before changing project files.'}\nDo not create or edit project files in this placeholder. Use safs --help or safs COMMAND --help for syntax.\n${end}\n`;
  const a = previous.indexOf(begin), b = previous.indexOf(end);
  if ((a < 0) !== (b < 0) || (a >= 0 && b < a)) throw new Error(`Malformed SAFS instruction block: ${target}`);
  const next = a < 0 ? previous + (previous && !previous.endsWith('\n') ? '\n' : '') + block
    : previous.slice(0, a) + block + previous.slice(b + end.length).replace(/^\n/, '');
  if (next !== previous) await writeFile(target, next, { mode: 0o600 });
}

/** Remove instruction blocks written by pre-global-CLI releases. */
export async function updateCliInstructions(parent: string) {
  for (const name of ['AGENTS.md', 'CLAUDE.md']) {
    const target = path.join(parent, name);
    let previous = '';
    try {
      const stat = await lstat(target);
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Refusing non-regular instruction file: ${target}`);
      previous = await readFile(target, 'utf8');
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    const a = previous.indexOf(begin), b = previous.indexOf(end);
    if ((a < 0) !== (b < 0) || (a >= 0 && b < a)) throw new Error(`Malformed SAFS instruction block: ${target}`);
    const unrelated = a < 0 ? previous : previous.slice(0, a) + previous.slice(b + end.length).replace(/^\n/, '');
    const next = unrelated;
    if (next === previous) continue;
    if (!next) await unlink(target);
    else await writeFile(target, next, { mode: 0o600 });
  }
}
