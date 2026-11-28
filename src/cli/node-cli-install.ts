import * as path from 'node:path';
import { chmod, cp, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import type { CommandPlan } from '../platform/platform';

export class NodeRuntimeUnavailableError extends Error {
  constructor() {
    super('未检测到可用的 Node.js 18 或以上版本。安装或升级后，请完全退出所有 VS Code 窗口，再重新打开 SAFS 远程工作区或终端；仅重新加载窗口不会更新 PATH。');
    this.name = 'NodeRuntimeUnavailableError';
  }
}

export async function requireNodeRuntime(
  probe: () => Promise<{ exitCode: number; stdout: string }>
): Promise<void> {
  const result = await probe().catch(() => undefined);
  if (!result || result.exitCode !== 0 || Number(/^v(\d+)\.\d+\.\d+\s*$/.exec(result.stdout.trim())?.[1] ?? 0) < 18) {
    throw new NodeRuntimeUnavailableError();
  }
}

export async function resolveNodeRuntime(
  home: string, platform: NodeJS.Platform, nvmDirectory: string | undefined,
  probe: (executable: string) => Promise<{ exitCode: number; stdout: string }>
): Promise<string | undefined> {
  try {
    await requireNodeRuntime(() => probe('node'));
    return undefined;
  } catch (error) {
    if (!(error instanceof NodeRuntimeUnavailableError)) throw error;
  }
  if (platform !== 'win32') {
    const roots = [...new Set([nvmDirectory, path.join(home, '.nvm')].filter(
      (root): root is string => !!root && path.isAbsolute(root)
    ))];
    for (const root of roots) {
      const versions = path.join(root, 'versions', 'node');
      const entries = await readdir(versions).catch(() => [] as string[]);
      const candidates = entries.flatMap(name => {
        const match = /^v(\d+)\.(\d+)\.(\d+)$/.exec(name);
        if (!match || Number(match[1]) < 18) return [];
        return [{ name, major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) }];
      }).sort((a, b) => b.major - a.major || b.minor - a.minor || b.patch - a.patch);
      for (const candidate of candidates) {
        const bin = path.join(versions, candidate.name, 'bin');
        try {
          await requireNodeRuntime(() => probe(path.join(bin, 'node')));
          return bin;
        } catch (error) {
          if (!(error instanceof NodeRuntimeUnavailableError)) throw error;
        }
      }
    }
  }
  throw new NodeRuntimeUnavailableError();
}

export type NodeCliPlatform = NodeJS.Platform;

/** Parse the stable `safs --version` output without accepting unrelated numbers. */
export function parseNodeCliVersion(output: string): string | undefined {
  return /^safs\s+v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\s*$/m.exec(output)?.[1];
}

export function globalNodeCli(home: string, platform: NodeCliPlatform): string {
  return platform === 'win32'
    ? path.join(home, 'AppData', 'Local', 'SAFS', 'bin', 'safs.cmd')
    : path.join(home, '.local', 'bin', 'safs');
}

export function nodeCliConnectionPath(executable: string): string {
  return path.join(path.dirname(executable), '.safs-connection.json');
}


export type NodeCliSkillTarget = 'agents' | 'claude' | 'codex' | 'copilot';

export function globalNodeCliSkill(
  home: string, target: NodeCliSkillTarget = 'agents'
): string {
  const directory = target === 'copilot' ? '.copilot' : `.${target}`;
  return path.join(home, directory, 'skills', 'safs-cli');
}

/** Install the extension-bundled Skill directly, without depending on a CLI subcommand. */
export async function installGlobalNodeCliSkill(
  home: string, target: NodeCliSkillTarget, source: string
): Promise<string> {
  const destination = globalNodeCliSkill(home, target);
  const sourceSkill = path.join(source, 'safs-cli');
  await lstat(path.join(sourceSkill, 'SKILL.md'));
  await lstat(path.join(sourceSkill, 'references', 'commands.md'));
  await mkdir(path.dirname(destination), { recursive: true });
  await rm(destination, { recursive: true, force: true });
  await cp(sourceSkill, destination, { recursive: true });
  return destination;
}

/** Update only user-level Skill targets that are already installed. */
export async function updateInstalledNodeCliSkills(
  home: string, install: (target: NodeCliSkillTarget) => Promise<void>
): Promise<void> {
  for (const target of ['agents', 'claude', 'codex', 'copilot'] as const) {
    const existing = await lstat(path.join(globalNodeCliSkill(home, target), 'SKILL.md'))
      .catch((error) => {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        return undefined;
      });
    if (existing) await install(target);
  }
}

export async function removeGlobalNodeCliSkill(
  home: string, target: NodeCliSkillTarget = 'agents'
): Promise<string> {
  const directory = globalNodeCliSkill(home, target);
  await rm(directory, { recursive: true, force: true });
  return directory;
}


/**
 * Build the PowerShell invocation that adds the installed CLI directory to the
 * user's PATH. Windows PowerShell treats arguments following `-Command` as
 * more command text in some invocation modes, so pass the directory through
 * the child environment instead of appending it after the script.
 */
export function windowsUserPathUpdatePlan(binDirectory: string): CommandPlan {
  const variable = 'SAFS_CLI_BIN_DIRECTORY';
  const script = [
    `$dir=$env:${variable}`,
    "if([string]::IsNullOrWhiteSpace($dir)){throw 'Missing SAFS CLI bin directory'}",
    "$value=[Environment]::GetEnvironmentVariable('Path','User')",
    "$parts=if($value){$value -split ';'}else{@()}",
    "if($parts -notcontains $dir){[Environment]::SetEnvironmentVariable('Path',(($parts+$dir)-join ';'),'User')}"
  ].join(';');
  return {
    command: 'powershell.exe',
    args: ['-NoProfile', '-NonInteractive', '-Command', script],
    env: { [variable]: binDirectory }
  };
}

export function windowsUserPathRemovePlan(binDirectory: string): CommandPlan {
  const variable = 'SAFS_CLI_BIN_DIRECTORY';
  const script = [
    `$dir=$env:${variable}`,
    "$value=[Environment]::GetEnvironmentVariable('Path','User')",
    "$target=$dir.TrimEnd('\\')",
    "$parts=if($value){@($value -split ';' | Where-Object { $_ -and $_.Trim().TrimEnd('\\') -ine $target })}else{@()}",
    "$next=$parts -join ';'",
    "if($next -ne $value){[Environment]::SetEnvironmentVariable('Path',$next,'User')}"
  ].join(';');
  return {
    command: 'powershell.exe',
    args: ['-NoProfile', '-NonInteractive', '-Command', script],
    env: { [variable]: binDirectory }
  };
}

const windowsCliLauncher = '@echo off\r\nnode "%~dp0safs-cli.js" %*\r\n';
const windowsBashLauncher = '#!/usr/bin/env bash\nexec node "$(cygpath -u "$(dirname "${BASH_SOURCE[0]}")")/safs-cli.js" "$@"\n';
function windowsGitBashLauncherPath(binDirectory: string): string {
  return path.join(binDirectory, 'safs');
}

async function installWindowsGitBashLauncher(binDirectory: string): Promise<void> {
  const launcher = windowsGitBashLauncherPath(binDirectory);
  const temporary = `${launcher}.${randomBytes(6).toString('hex')}.tmp`;
  const previous = await readFile(launcher, 'utf8').catch((error) => {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  });
  if (previous !== undefined && previous !== windowsBashLauncher) {
    throw new Error(`已有其他 safs 命令，未覆盖：${launcher}`);
  }
  await mkdir(path.dirname(launcher), { recursive: true });
  try {
    await writeFile(temporary, windowsBashLauncher, { mode: 0o755, flag: 'wx' });
    await rename(temporary, launcher);
  } finally {
    await rm(temporary, { force: true });
  }
}

/** Verify payload and launcher, including legacy executables that shadow .cmd. */
export async function nodeCliMatchesBundle(
  executable: string, platform: NodeCliPlatform, source: string
): Promise<boolean> {
  try {
    const directory = path.dirname(executable);
    const payload = platform === 'win32' ? path.join(directory, 'safs-cli.js') : executable;
    const [installed, bundled] = await Promise.all([readFile(payload), readFile(source)]);
    if (!installed.equals(bundled)) return false;
    if (platform === 'win32') {
      if (await readFile(executable, 'utf8') !== windowsCliLauncher) return false;
      if (await readFile(windowsGitBashLauncherPath(directory), 'utf8') !== windowsBashLauncher) return false;
      if (await lstat(path.join(directory, 'safs.exe')).then(() => true, () => false)) return false;
    }
    return true;
  } catch { return false; }
}

/** Install the bundled Node.js CLI without downloading platform binaries. */
export async function installNodeCli(
  home: string, platform: NodeCliPlatform, version: string,
  source: string
): Promise<string> {
  const destination = globalNodeCli(home, platform);
  const directory = path.dirname(destination);
  const content = await readFile(source, 'utf8');
  if (!content.startsWith('#!/usr/bin/env node') || !content.includes(version)) {
    throw new Error('打包的 Node.js CLI 无效或版本不一致');
  }
  await mkdir(directory, { recursive: true });
  if (platform !== 'win32') {
    const previous = await readFile(destination, 'utf8').catch((error) => {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return undefined;
    });
    const isSafs = previous?.includes('safs_cli_batch')
      || (previous?.startsWith('#!/usr/bin/env node') && previous.includes('SAFS_CONFIG')
        && previous.includes('list_remote_workspaces') && previous.includes('.safs-connection.json'));
    if (previous !== undefined && previous !== content && !isSafs) {
      throw new Error(`已有其他 safs 命令，未覆盖：${destination}`);
    }
  }
  const payload = platform === 'win32' ? path.join(directory, 'safs-cli.js') : destination;
  const temporary = `${payload}.${randomBytes(6).toString('hex')}.tmp`;
  const launcherTemporary = `${destination}.${randomBytes(6).toString('hex')}.tmp`;
  if (platform === 'win32') {
    const existing = await lstat(destination).catch((error) => {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return undefined;
    });
    if (existing && !existing.isFile()) throw new Error('SAFS CLI 启动入口不是普通文件');
  }
  try {
    await writeFile(temporary, content, { mode: 0o755, flag: 'wx' });
    if (platform === 'win32') await writeFile(launcherTemporary, windowsCliLauncher, { flag: 'wx' });
    await rename(temporary, payload);
    if (platform === 'win32') {
      await rename(launcherTemporary, destination);
      await installWindowsGitBashLauncher(directory);
      await rm(path.join(directory, 'safs.exe'), { force: true });
    } else { await chmod(destination, 0o755); }
  } finally {
    await Promise.all([rm(temporary, { force: true }), rm(launcherTemporary, { force: true })]);
  }
  return destination;
}

const pathBegin = '# SAFS CLI PATH BEGIN';
const pathEnd = '# SAFS CLI PATH END';

async function ensureUnixProfilePath(profile: string): Promise<void> {
  let previous = '';
  try { previous = await readFile(profile, 'utf8'); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const start = previous.indexOf(pathBegin), finish = previous.indexOf(pathEnd);
  if ((start < 0) !== (finish < 0) || (start >= 0 && finish < start)) {
    throw new Error(`Malformed SAFS PATH block: ${profile}`);
  }
  const unrelated = start < 0 ? previous
    : previous.slice(0, start) + previous.slice(finish + pathEnd.length).replace(/^\n/, '');
  const block = `${pathBegin}\nexport PATH="$HOME/.local/bin:$PATH"\n${pathEnd}\n`;
  const next = `${unrelated}${unrelated && !unrelated.endsWith('\n') ? '\n' : ''}${block}`;
  if (next !== previous) await writeFile(profile, next, { mode: 0o600 });
}

export function withoutSafsPathBlock(content: string): string {
  const pattern = new RegExp(
    `(?:^|\\n)${pathBegin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?\\n`
    + `[\\s\\S]*?\\r?\\n${pathEnd.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\r?\\n|$)`,
    'g'
  );
  return content.replace(pattern, (match) => match.startsWith('\n') ? '\n' : '');
}

async function removeUnixProfilePath(profile: string): Promise<void> {
  let previous = '';
  try { previous = await readFile(profile, 'utf8'); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  const next = withoutSafsPathBlock(previous);
  if (next !== previous) await writeFile(profile, next, { mode: 0o600 });
}

export async function ensureUnixCliPath(home: string): Promise<void> {
  // POSIX login shells read .profile, while macOS and many Linux zsh setups
  // read .zprofile instead. Keep both entry points consistent so a newly
  // opened terminal can resolve the user-level global command.
  await ensureUnixProfilePath(path.join(home, '.profile'));
  await ensureUnixProfilePath(path.join(home, '.zprofile'));
}

/** Remove the global CLI, all supported global Skills, and Unix PATH entries. */
export async function removeNodeCli(
  home: string, platform: NodeCliPlatform
): Promise<string> {
  const executable = globalNodeCli(home, platform);
  const directory = path.dirname(executable);
  await Promise.all([
    rm(executable, { force: true }),
    rm(path.join(directory, 'safs-cli.js'), { force: true }),
    ...(platform === 'win32' ? [
      rm(path.join(directory, 'safs.exe'), { force: true }),
      rm(windowsGitBashLauncherPath(directory), { force: true })
    ] : []),
    rm(nodeCliConnectionPath(executable), { force: true }),
    ...(['agents', 'claude', 'codex', 'copilot'] as const).map((target) =>
      rm(globalNodeCliSkill(home, target), { recursive: true, force: true })
    ),
    ...(platform !== 'win32' ? [
      removeUnixProfilePath(path.join(home, '.profile')),
      removeUnixProfilePath(path.join(home, '.zprofile'))
    ] : [])
  ]);
  return executable;
}
