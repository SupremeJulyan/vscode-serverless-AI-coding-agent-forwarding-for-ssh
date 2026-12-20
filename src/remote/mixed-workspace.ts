import { createHash, randomUUID } from 'node:crypto';
import { link, lstat, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { parse, type ParseError } from 'jsonc-parser';
import { agentCwdDirectoryName, safeAgentCwdName } from '../agent/agent-cwd';
import type { BridgeConfig } from '../config/config';

interface MixedWorkspace {
  storage: string;
  localRoot: string;
  remoteUri: string;
  remotePath: string;
  mount: string;
}

const directory = 'mixed-workspaces';

export function isManagedWorkspace(storage: string, file: string): boolean {
  const parent = path.relative(path.join(storage, directory), path.dirname(file));
  if (!parent) return /-[a-f0-9]{24}\.code-workspace$/.test(path.basename(file));
  return /^[a-f0-9]{24}$/.test(parent) && / \[[^\]]+\]\.code-workspace$/.test(path.basename(file));
}

/** A restored workspace can outlive the global rename map. Never infer an
 * endpoint just from the display label or the SSH account name. */
export async function recoverMixedMount(localRoot: string, config: BridgeConfig): Promise<string | undefined> {
  let record;
  try {
    record = JSON.parse(await readFile(path.join(localRoot, '.safs-placeholder.json'), 'utf8'));
  } catch { return undefined; }
  if (typeof record?.remoteRoot !== 'string' || !path.posix.isAbsolute(record.remoteRoot)) return undefined;
  const hosts = config.hosts.filter(host => host.ip === record.host && host.user === record.user
    && (host.port ?? 22) === record.port);
  if (hosts.length !== 1 || path.basename(localRoot) !== agentCwdDirectoryName(
    record.host, record.port, record.user, record.remoteRoot
  )) return undefined;
  const mounts = config.mounts.filter(mount => mount.host === hosts[0].name);
  return mounts.length === 1 ? mounts[0].name : undefined;
}

// A second window can open the same target while we prepare it. Publish complete
// files exclusively and never overwrite an existing file or follow a symlink.
async function createOnce(file: string, data: object): Promise<boolean> {
  const existing = await lstat(file).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (existing) {
    if (!existing.isFile()) throw new Error(`SAFS：不是普通文件：${file}`);
    return false;
  }
  const temp = file + '.' + randomUUID();
  await writeFile(temp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  try {
    await link(temp, file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    if (!(await lstat(file)).isFile()) throw new Error(`SAFS：不是普通文件：${file}`);
    return false;
  } finally {
    await unlink(temp);
  }
}

async function ensureDirectory(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  if (!(await lstat(dir)).isDirectory()) throw new Error(`SAFS：不是普通目录：${dir}`);
}

export async function prepareMixedWorkspace(
  { storage, localRoot, remoteUri, remotePath, mount }: MixedWorkspace
): Promise<string> {
  // Only ever configure the local placeholder. Workspace-level excludes would
  // also hide the remote project. Existing folder settings belong to the user.
  if (!(await lstat(localRoot)).isDirectory()) throw new Error(`SAFS：占位目录无效：${localRoot}`);
  const settings = path.join(localRoot, '.vscode');
  await ensureDirectory(settings);
  await createOnce(path.join(settings, 'settings.json'), { 'files.exclude': { '**/*': true } });

  const parent = path.join(storage, directory);
  await ensureDirectory(parent);
  const label = path.posix.basename(remotePath) || '/';
  const key = createHash('sha256').update(JSON.stringify([localRoot, remoteUri])).digest('hex').slice(0, 24);
  // VS Code uses the filename as the workspace title. Keep the identity out of it.
  const target = path.join(parent, key);
  await ensureDirectory(target);
  const title = safeAgentCwdName(label === '/' ? 'root' : label);
  const file = path.join(target, `${title} [${safeAgentCwdName(mount).replace(/_$/, '') || 'SAFS'}].code-workspace`);
  const folders = [
    { name: `${label} · SAFS Agent`, path: localRoot },
    { name: `${remotePath} [${mount}]`, uri: remoteUri }
  ];
  if (!await createOnce(file, { folders })) {
    const errors: ParseError[] = [];
    const saved = parse(await readFile(file, 'utf8'), errors, { allowTrailingComma: true })?.folders;
    if (errors.length || !Array.isArray(saved) || saved.length !== 2 ||
      saved[0]?.path !== localRoot || saved[1]?.uri !== remoteUri) {
      throw new Error(`SAFS：混合工作区的目录已被修改。请另存该文件后移走原文件，或改用虚拟模式：${file}`);
    }
  }
  return file;
}
