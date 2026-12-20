import { localMutationBackupRoot, pruneLocalMutationBackups } from './remote/local-mutation-backup';
import { captureMutationBackup } from './remote/mutation-backup';
import { exceedsDeleteSnapshotLimit } from './remote/delete-snapshot-size';
import { notificationWindow } from './ui/notification-window';
import { withTransferProgress } from './ui/transfer-progress';
import { refreshWorkspaceUri } from './remote/refresh-workspace-uri';
import { isManagedWorkspace, prepareMixedWorkspace, recoverMixedMount } from './remote/mixed-workspace';
import { collectMountAliases, resolveMountAlias } from './config/mount-aliases';
import { renameDirectoryHistory, renameEnabledMounts, renameMountEntries } from './config/rename-mount-state';
import { normalizeHostNames } from './config/normalize-host-names';
import { renameLiveMounts } from './config/rename-live-mounts';
import { confirmDelete, deleteSyncHistory } from './ui/confirm-delete';
import { autoPrepareCli, uninstallPreparedCli } from './cli/auto-prepare';
import { openSelectedDirectory } from './remote/open-selected-directory';
import { openMountHome } from './remote/open-mount-home';
import { promptNewHost, type InputOptions } from './config/prompt-new-host';
import { describeStatusEntry } from './ui/status-entry';
import { openTerminalDirectory, startTerminalForwarding } from './terminal/open-terminal-directory';
import { resolveRemoteDirectory } from './remote/resolve-directory';
import { selectDirectoryMount } from './remote/select-directory-mount';
import { saveForwardingPreference } from './agent/forwarding-preference';
import { handleRepeatSync, showRepeatSyncPrompt } from './sync/repeat-sync-prompt';
import { startAndRecordSyncMirror, startDownloadMirror, startUploadedMirror } from './sync/start-sync-mirror';
import { historyOpenTarget } from './sync/history-open-target';
import { migrateSessionCwds, needsSessionMigration } from './patches/session-cwd';
import { Preparation } from './shared/preparation';
import { adoptedRemoteSaveResult } from './remote/save-result';
import { saveRemoteSnapshot, remoteSnapshotDiffCommand, remoteSnapshotRestoreCommand, remoteSnapshotTextPairCommand } from './remote/remote-snapshot';
import { saveConfirmation } from './remote/save-confirmation';
import { operationMetric } from './shared/operation-metric';
import { untilCancelled, cancellableStep, isUiCancellation, UiOperationGate } from './ui/ui-operation';
import { handleNotification } from './ui/notification';
import { AsyncLocalStorage } from 'node:async_hooks';
import { ConfigLiveReload, configChanges } from './config/config-live-reload';
import { registerConfigDiagnostics } from './config/config-diagnostics';
import { createRemoteGitBundle } from './git/remote-git-bundle';
import {
  applySuccessfulPushReceipt, recordSuccessfulPush, localGitRunner, pushReceiptKey,
  pushThroughLocalGit, resolvePushTarget, resolveShallowBoundaries,
  successfulPushReceipt, SuccessfulPushReceipt, validatePushUrl
} from './git/local-git-push';
import {
  pullThroughLocalGit, resolvePullTarget, fetchThroughLocalGit, resolveFetchTarget,
  LocalGitAuthenticationError
} from './git/local-git-pull';
import { RemoteGit, gitCommand, GitResult } from './git/remote-git';
import { cloneThroughLocalGit, initializeRemoteGit, validateGitIdentity, CloneTransport } from './git/git-bootstrap';
import { discoverGitRepositories } from './git/git-discovery';
import { RemoteGitScm } from './git/remote-git-scm';
import { RemoteGitHistory } from './git/remote-git-history';
import { RemoteGitView } from './git/git-view';
import { updateCliInstructions, writeCliConnectionFile, writePlaceholderGuidance } from './cli/cli-integration';
import {
  ensureUnixCliPath, globalNodeCli, globalNodeCliSkill, installGlobalNodeCliSkill, installNodeCli, removeNodeCli,
  NodeRuntimeUnavailableError, resolveNodeRuntime, updateInstalledNodeCliSkills, NodeCliSkillTarget,
  nodeCliConnectionPath, nodeCliMatchesBundle,
  parseNodeCliVersion,
  windowsUserPathRemovePlan, windowsUserPathUpdatePlan
} from './cli/node-cli-install';
import { searchCommand, RemoteSearchOptions } from './remote/remote-search';
import { RemoteReadOptions } from './remote/remote-read';
import { readTextWithLineLookup } from './remote/remote-line-read';
import { pageDirectory, searchResult } from './remote/remote-results';
import * as os from 'node:os';
import * as path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { access, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, unlink, utimes } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import * as vscode from 'vscode';
import {
  BridgeConfig, deriveMounts, ensureConfigFile, expandHome, HostConfig, loadConfig, MountConfig,
  parseSshLogin, removeAccountConfig, removeHostGroupAccounts, resolveMount, saveConfig, setConfigReadPatch
} from './config/config';
import {
  hierarchicalHostName, mountAliasCandidates, mountConnectionLabel, mountNameFor
} from './config/mount-aliases';
import { ConfigFocus, resolveConfigFocus, hostConfigOffset } from './config/config-focus';
import { accountTargetIndex } from './config/host-accounts';
import { SshPasswordMigration, needsPasswordMigration } from './patches/ssh-passwords';
import { hostPasswordKey, resolveHostCredential } from './security/host-credentials';
import { promptSshPassword } from './security/password-prompt';
import { setSshCredentialRetry } from './ssh2/shared-connection';
import { agentHttpRouterPort, createPlatformAdapter, platformExtensionStateKey } from './platform/platform';
import { executeCaptured, missingExecutableName } from './platform/process';
import { SshTerminal } from './ssh2/terminal';
import {
  closeSshConnections, executeSshCommand, type SshCommandResult
} from './ssh2/command';
import {
  configEntryOffset, passwordValueOffset
} from './config/authentication';
import { AgentBackendServer, AgentToolError } from './agent/agent-backend';
import { BackendLifecycle } from './agent/backend-lifecycle';
import { findWorkspaceId, writeWorkspaceId } from './agent/workspace-id';
import { AgentIpcRouter, matchingCliRoute, workspaceIdFor } from './agent/agent-ipc-router';
import { ipcPath } from './agent/agent-ipc';
import { AgentMcpServer } from './mcp/agent-mcp';
import { AgentHttpRouter, agentTaggedMcpUrl } from './mcp/agent-http-router';
import { addRecordedMcpAgentName, agentMcpModeEnabled, normalizeAgentInterface, recordedMcpAgentNames, shouldCopyMcpUninstallPrompt } from './mcp/agent-interface';
import { AgentActivityStore } from './agent/agent-activity';
import { AgentActivityViewProvider, AgentTerminalTargetState, agentActivityViewId } from './agent/agent-activity-view';
import { AccountDiscoveryTasks } from './agent/account-discovery-tasks';
import { AgentDiscoveryError, AgentWorkspacePublisher, discoverAgentWorkspaces } from './agent/agent-discovery';
import { RemoteWorkspacesViewProvider, remoteWorkspacesViewId } from './agent/remote-workspaces-view';
import {
  ensureAgentCwdPlaceholder, ensureAgentCwdSubdirectory, legacyAgentCwdPath,
  readLastRemoteDirectory, writeLastRemoteDirectory, agentCwdDirectoryName
} from './agent/agent-cwd';
import { connectSftp } from './ssh2/sftp-client';
import { SftpSession } from './ssh2/session';
import { writeStreamToFile, pipeStreams } from './transfer/stream-file';
import { withLocalDownloadLease } from './transfer/download-lease';
import { commitDownloadPart } from './transfer/download-commit';
import { downloadRemoteDirectoryTree } from './transfer/remote-download';
import { resolveDownloadSource } from './transfer/remote-download-source';
import { localTransferTempPath } from './transfer/temp-path';
import { uploadRemoteTree } from './transfer/remote-upload';
import { isConnectionError, SftpConnectionPool } from './ssh2/connection-pool';
import { RemoteSyncManager, RemoteSyncTask } from './sync/remote-sync';
import { scanRemote } from './sync/sync-diff';
import { SyncCoordinator } from './sync/sync-coordination';
import {
  placeholderPathForRemote, remotePathForUri, RemoteFolder, RemoteFolderRegistry, SftpFileSystemProvider,
  workspacePathForRemote, isWorkspaceUriPath
} from './ssh2/filesystem-provider';
import {
  isRemotePathInsideRoot, parseRemoteUri, remoteFileSystemScheme, remoteUri,
  RemoteUriLocation, setMountAliasResolver
} from './ssh2/uri';
import { setWslBundlePath } from './platform/wsl-bridge';
import { setRemoteShellIntegrationBundlePath } from './terminal/remote-shell-integration';
import { setKnownHostsFilePath } from './security/host-key';
import { appendBackendCommandLog, appendBackendToolLog } from './agent/operation-log';
import {
  validateLocalDownloadTarget, validateLocalUploadSource
} from './transfer/local-transfer-path';
import { redactSensitiveText } from './security/redact';
import {
  applyRemoteTextEdits, maxRemoteEditFileBytes, RemoteTextEdit
} from './remote/remote-edit';
import { shellQuote } from './shared/shell-quote';
import {
  evaluateBackendCommandPolicy, readBackendCommandPolicySettings
} from './security/command-policy';
import { remoteCommandBoundaryViolation, remoteCommandRealpathBoundaryViolation, remoteCommandWriteTargets } from './security/remote-command-boundary';
import { testLoopbackProxy } from './platform/proxy-diagnostic';
import { remoteConnectionShortcutHint } from './ui/shortcut-hint';
import {
  TerminalCommandOutputCapture, terminalForwardingCommand
} from './terminal/terminal-command-forwarding';
import {
  cleanTerminalDiagnostic, decodeTerminalDiagnostic, isRemoteDirectoryPermissionDenied,
  isTransientTerminalConnectionFailure,
  nextAutoReconnectAttempt, shouldRecoverTerminalExit,
  terminalReconnectDelayMs
} from './terminal/terminal-diagnostics';
import { isSshAuthenticationFailure } from './terminal/terminal-routing';
import {
  findRemoteTerminalPaths, resolveRemoteTerminalCwdReport,
  resolveRemoteTerminalPath
} from './terminal/terminal-links';

const commandPrefix = 'safs';
const platformAdapter = createPlatformAdapter();

const platformStateKey = (name: string): string =>
  platformExtensionStateKey(name, platformAdapter.kind);
const terminalIdentityEnv = 'SERVERLESS_REMOTE_TERMINAL_ID';
const agentBackendTokenSecret = platformStateKey('agentBackendToken');
const agentMcpTokenSecret = platformStateKey('agentMcpToken');
const aiForwardMountsKey = platformStateKey('aiForwardMounts');
const directoryHistoryKey = platformStateKey('directoryHistory');
/** 旧配置名 → 当前配置名：配置改名后已保存的窗口/标签页 URI 仍然能打开。 */
const mountRenamesKey = platformStateKey('mountRenames');
const mountRenames = new Map<string, string>();
/** 已安装用户级 SAFS CLI 的平台与安装路径；用于跳过平台未变且文件尚在时的重复刷新。 */
const cliInstallKey = platformStateKey('cliInstall');
const mcpInstallKey = platformStateKey('mcpInstall');
const mcpInstalledAgentsKey = platformStateKey('mcpInstalledAgentsV1');
const mcpUninstallPrompts = new UiOperationGate();
const gitPushReceiptsKey = platformStateKey('gitPushReceiptsV1');
/** Serialize automatic mount activation and recovery preference updates. */
let aiForwardUpdate: Promise<void> = Promise.resolve();
const defaultConfigPath = '~/.safs/config.json';
const openConfigAction = 'Open Config';
const addHostAccountAction = '添加主机账号';
const reconnectRemoteTerminalAction = '重连终端';
const viewSafsLogAction = '查看 SAFS 日志';
const addTerminalLinkMountAction = '添加主机账号';
const openTerminalLinkConfigAction = '打开配置';
const logClearIntervalMs = 24 * 60 * 60 * 1000;
/** 普通退出只恢复一次，避免认证失败等永久错误触发反复登录。 */
const maxTerminalAutoReconnectAttempts = 1;
/** 明确的瞬时网络错误持续退避重试，直到网络恢复或用户手动关闭终端。 */
const maxTransientTerminalAutoReconnectAttempts = Number.POSITIVE_INFINITY;
/** 存活达到该时长的终端视为稳定连接，后续断开重新从第 1 次重连计数。 */
const terminalAutoReconnectStableMs = 60_000;

let output: vscode.OutputChannel;
let bridgeOutput: vscode.LogOutputChannel | undefined;
let backend: AgentBackendServer | undefined;
let backendBoundMountName: string | undefined;
const backendLifecycle = new BackendLifecycle<AgentBackendServer>();
const mcpLifecycle = new BackendLifecycle<AgentMcpServer>();
let ipcRouter: AgentIpcRouter | undefined;
let ipcRouterCreation: Promise<AgentIpcRouter> | undefined;
let ipcRouterStart: Promise<AgentIpcRouter> | undefined;
/** 每个目标 CLI 在本次 Extension Host 生命周期只做一次真实版本检查。 */
const cliVersionChecks = new Map<string, Promise<string | undefined>>();
let cliSetupError: string | undefined;
const cliPreparation = new Preparation<{ cliExecutable?: string }>();
const cliAutoPrepareDisabledKey = 'safs.cliAutoPrepareDisabled';
const cliNodeInstallSkippedKey = 'safs.cliNodeInstallSkipped';
const cliFirstRunCheckedKey = 'safs.cliFirstRunChecked';
let agentIpcRouterHeartbeat: NodeJS.Timeout | undefined;
let mcpServer: AgentMcpServer | undefined;
let mcpRouter: AgentHttpRouter | undefined;
let vscodeContext: vscode.ExtensionContext;
let pool: SftpConnectionPool;
let registry: RemoteFolderRegistry;
let provider: SftpFileSystemProvider;
let agentActivityStore: AgentActivityStore;
let agentActivityView: AgentActivityViewProvider;
const agentInstanceId = randomBytes(12).toString('hex');
const agentWorkspacePublisher = new AgentWorkspacePublisher(agentInstanceId);
const backgroundAgentScope = new AsyncLocalStorage<{
  mountName: string; remotePath: string; endpointKey: string;
}>();
const backgroundAgentConnection = new AsyncLocalStorage<boolean>();
const accountDiscoveryTasks = new AccountDiscoveryTasks();
const backgroundAgentWorkspaces = new Map<string, {
  account: string;
  remotePath: string;
  home: boolean;
  renew: () => Promise<void>;
  publisher: AgentWorkspacePublisher;
  server: AgentBackendServer;
}>();
let backgroundAgentRefresh: Promise<void> | undefined;
let backgroundAgentStopping = false;
let agentWorkspaceHeartbeat: NodeJS.Timeout | undefined;
let lastAgentDiscoveryState = '';
let lastForwardingSignature = '';
let safsStatusBar: vscode.StatusBarItem | undefined;
let statusBarSyncTask: RemoteSyncTask | undefined;
let statusBarGitAvailable = false;
let statusBarGitTooltip = '';
/** Session-only opt-in target for executing Agent commands in a visible SAFS terminal. */
let agentCommandTerminal: vscode.Terminal | undefined;
/** Live workspace root reported by the selected terminal in terminal-only mode. */
let agentCommandTerminalCwd: string | undefined;
/** Workspace-scoped opt-in to terminal-direct Agent execution. */
let agentTerminalDirectMode = false;
/** Serialize terminal-target refreshes emitted by shell and workspace events. */
let agentCommandTerminalRefresh: Promise<void> = Promise.resolve();
const busyAgentCommandTerminals = new WeakSet<vscode.Terminal>();
let refreshTree: () => void = () => undefined;
/** SAFS 视图实例：标题栏命令要读当前选中项（打开配置定位用）。 */
let mountsTreeView: vscode.TreeView<TreeElement> | undefined;
const openingTerminalIds = new Set<string>();
let lastReadConfig: BridgeConfig | undefined;
const managedRemoteTerminals = new Map<vscode.Terminal, {
  mount: MountConfig;
  remoteCwd: string;
  connectionError?: string;
  cancelled?: boolean;
  startedAt: number;
  /** SSH 终端实例：live-sync 用它安全补发 cd（shell 就绪前入队）。 */
  pty?: SshTerminal;
  diagnostic?: { file: string; command: string };
}>();
/** 自动重连计数（key：mount\0remoteCwd），防止异常退出时无限自动重连。 */
const autoReconnectFails = new Map<string, number>();

interface SafsTerminalLink extends vscode.TerminalLink {
  mountName: string;
  remotePath: string;
  remoteRoot: string;
  line?: number;
  column?: number;
}

/** 当前窗口对应挂载的活动传输通道；非远程窗口或尚未连接时返回 undefined。 */
function currentSessionTransport(): 'sftp' | 'scp' | undefined {
  // 激活早期 pool/registry 可能还未创建（状态栏先于连接池初始化）。
  if (!pool || !registry) return undefined;
  const location = currentRemoteLocation();
  const folder = location ? registry.get(location.mountName) : undefined;
  return folder ? pool.transport(folder.hostName) : undefined;
}

/** 优先显示同步、Git，再显示实际连接的传输通道。 */
function refreshSafsEntryLabel(): void {
  if (!safsStatusBar) return;
  safsStatusBar.name = 'SAFS 状态';
  const entry = describeStatusEntry({
    sync: statusBarSyncTask,
    gitAvailable: statusBarGitAvailable,
    gitTooltip: statusBarGitTooltip,
    transport: currentSessionTransport,
    describeHost: () => {
      const location = currentRemoteLocation();
      const folder = location && registry?.get(location.mountName);
      const host = lastReadConfig?.hosts.find(candidate => candidate.name === folder?.hostName);
      if (!host) return undefined;
      return `主机：${hierarchicalHostName(host, lastReadConfig?.host_aliases)}\n账号：${host.user}`;
    }
  });
  if (!entry) {
    safsStatusBar.hide();
    return;
  }
  safsStatusBar.text = entry.text;
  safsStatusBar.tooltip = entry.tooltip;
  safsStatusBar.show();
}

let syncManager: RemoteSyncManager | undefined;
let syncCoordinator: SyncCoordinator | undefined;
const syncTasksKey = platformStateKey('syncTasks');
/** 旧版未按平台分键的同步任务键，启动时迁移一次。 */
const legacySyncTasksKey = 'safs.syncTasks';

async function saveSyncTasks(persist = true): Promise<void> {
  if (!syncManager) return;
  if (persist) {
    await vscodeContext.globalState.update(
      syncTasksKey,
      syncManager.list().map(({
        mountName, remotePath, localDir, isFile, fingerprintLines, resetLocalOnFirstSync
      }) => ({
        // 配置改过名的话存当前名字，别把旧名字写回去。
        mountName: mountRenames.get(mountName) ?? mountName,
        remotePath, localDir, isFile, fingerprintLines, resetLocalOnFirstSync
      }))
    );
  }
  refreshTree();
  void updateSyncStatusBar();
}

function historySyncTask(item: HistoryItem): RemoteSyncTask | undefined {
  const matches = (task: RemoteSyncTask) =>
    task.mountName === item.mountName && task.remotePath === item.path;
  const live = syncManager?.list().find(matches);
  if (live) return live;
  // 其它窗口启动的同步任务本窗口的 manager 里没有：按持久化的列表兜底，
  // 否则历史条目的按钮状态会错，删除时也不会去停真正在跑的任务。
  return vscodeContext?.globalState.get<RemoteSyncTask[]>(syncTasksKey, []).find(matches);
}

/** 找到包含指定本地路径的最具体同步任务。 */
function syncTaskForLocalPath(localPath: string): RemoteSyncTask | undefined {
  const resolvedPath = path.resolve(localPath);
  return [...(syncManager?.list() ?? [])]
    .sort((left, right) => path.resolve(right.localDir).length - path.resolve(left.localDir).length)
    .find((task) => {
      const localRoot = path.resolve(task.localDir);
      const relative = path.relative(localRoot, resolvedPath);
      if (relative === '..' || relative.startsWith(`..${path.sep}`)
        || path.isAbsolute(relative)) return false;
      return !task.isFile || relative === '';
    });
}

/** 把同步镜像中的本地路径映射回远程路径。 */
function syncedRemoteLocation(localPath: string): {
  mountName: string;
  remotePath: string;
} | undefined {
  const task = syncTaskForLocalPath(localPath);
  if (!task) return undefined;
  const relative = path.relative(path.resolve(task.localDir), path.resolve(localPath));
  return {
    mountName: task.mountName,
    remotePath: relative
      ? path.posix.join(task.remotePath, relative.split(path.sep).join('/'))
      : task.remotePath
  };
}

async function updateSyncStatusBar(): Promise<void> {
  if (!safsStatusBar) return;
  const localFolders = (vscode.workspace.workspaceFolders ?? [])
    .filter((folder) => folder.uri.scheme === 'file')
    .map((folder) => path.resolve(folder.uri.fsPath));
  let task: RemoteSyncTask | undefined;
  for (const candidate of syncManager?.list() ?? []) {
    const target = path.resolve(candidate.localDir);
    if (localFolders.some((folder) => folder === target)
      && await syncCoordinator?.isReady(
        candidate.mountName, candidate.remotePath, candidate.localDir
      )) {
      task = candidate;
      break;
    }
  }
  statusBarSyncTask = task;
  refreshSafsEntryLabel();
}

// 重开远程窗口后，首次远程文件激活时无条件把自动连接的终端移到该文件目录
// （配合标签页恢复，与 safs.terminalFollowsActiveFile 无关）；后续切换文件
// 是否同步才由该设置控制。
const restoredFileSyncPending = new Set<string>();

class ConfigActionRequiredError extends Error {
  constructor(
    message: string,
    readonly actions = [openConfigAction],
    readonly hostName?: string
  ) {
    super(message);
  }
}

function settings(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration('safs');
}

function agentTrace(stage: string, message: string): void {
  bridgeOutput?.debug(`[${stage}] ${message}`);
}

function logAsyncFailure(label: string, error: unknown): void {
  const detail = error instanceof Error ? error.stack ?? error.message : String(error);
  bridgeOutput?.error(`[${label}] ${redactSensitiveText(detail)}`);
}

function logBackendMessage(component: string, message: string): void {
  bridgeOutput?.info(`[${component}] ${message}`);
}

function configPath(): string {
  return expandHome(defaultConfigPath);
}

/**
 * 扩展独立的 known_hosts 文件（与配置文件同目录）。
 * 所有原生 SSH 会话在实际连接上校验此信任记录。
 */
function knownHostsFilePath(): string {
  return path.join(path.dirname(configPath()), 'known_hosts');
}

async function readConfig(): Promise<BridgeConfig> {
  try {
    const config = await loadConfig(configPath());
    lastReadConfig = config;
    return config;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new ConfigActionRequiredError(
        `No config file was found at ${configPath()}.`,
        [addHostAccountAction]
      );
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new ConfigActionRequiredError(`Cannot read ${configPath()}: ${message}`);
  }
}

function performanceLine(label: string, startedAt: number): void {
  bridgeOutput?.trace(`[性能] ${label}: ${(performance.now() - startedAt).toFixed(1)} ms`);
}

async function timedPhase<T>(label: string, action: () => Promise<T>): Promise<T> {
  const startedAt = performance.now();
  try {
    return await action();
  } finally {
    performanceLine(label, startedAt);
  }
}

const credentialCancellation = new AsyncLocalStorage<vscode.CancellationToken>();
const sessionPasswords = new Map<string, string>();
const pendingHostCredentials = new Map<string, Promise<HostConfig>>();
async function resolveStoredHostPassword(
  context: vscode.ExtensionContext, host: HostConfig
): Promise<HostConfig> {
  const key = hostPasswordKey(host);
  const pending = pendingHostCredentials.get(key);
  const token = credentialCancellation.getStore();
  const wait = async (operation: Promise<HostConfig>) => {
    const result = token ? await untilCancelled(token, () => operation) : await operation;
    if (!result) throw new vscode.CancellationError();
    const current = lastReadConfig?.hosts.find(candidate => candidate.name === result.name || hostPasswordKey(candidate) === hostPasswordKey(result));
    if (!current || configChanges({ hosts: [result], mounts: [] }, { hosts: [current], mounts: [] }).invalidated.length) {
      throw new Error('SSH 配置已更新，请重新打开远程目录或终端');
    }
    return { ...result, name: current.name };
  };
  if (pending) return wait(pending);
  const operation = resolveHostCredential(host, context.secrets, {
    sessionPasswords,
    promptPassword: () => backgroundAgentConnection.getStore()
      ? Promise.resolve(undefined)
      : promptSshPassword(`${host.user}@${host.ip}:${host.port ?? 22}`, credentialCancellation.getStore()),
    promptPrivateKey: () => backgroundAgentConnection.getStore() ? Promise.resolve(undefined) : selectPrivateKey(host),
    savePrivateKey: async keyPath => {
      const config = await readConfig();
      const current = config.hosts.find(candidate => hostPasswordKey(candidate) === key);
      if (!current) throw new Error('SSH 账号配置已删除');
      current.private_key_path = keyPath;
      await saveConfig(configPath(), config);
    }
  });
  pendingHostCredentials.set(key, operation);
  try { return await wait(operation); }
  finally { if (pendingHostCredentials.get(key) === operation) pendingHostCredentials.delete(key); }
}

async function resolvedHost(context: vscode.ExtensionContext, hostName: string): Promise<HostConfig> {
  const config = await readConfig();
  const host = config.hosts.find(candidate => candidate.name === hostName);
  if (!host) throw new Error(`SSH 主机不存在：${hostName}`);
  return resolveStoredHostPassword(context, host);
}

async function selectMount(placeHolder: string): Promise<MountConfig | undefined> {
  const config = await readConfig();
  if (config.mounts.length === 0) {
    throw new ConfigActionRequiredError(
      'No remote folders are configured yet.',
      [addHostAccountAction]
    );
  }
  const picked = await vscode.window.showQuickPick(config.mounts.map((mount) => {
    const host = resolveMount(config, mount).hostConfig;
    return {
      label: mountConnectionLabel(host, config.host_aliases),
      description: mount.remote_path === '.' ? undefined : mount.remote_path,
      mount
    };
  }), { placeHolder });
  return picked?.mount;
}

type AgentInterface = 'mcp' | 'cli';
let selectedAgentInterface: AgentInterface = 'cli';
function agentInterface(): AgentInterface { return selectedAgentInterface; }

function cliEnabled(): boolean { return agentInterface() === 'cli'; }


function windowOperationProfile(): 'full' | 'terminal' {
  return activeAgentCommandTerminal() ? 'terminal' : 'full';
}

function backendMcpToolProfile(): 'full' | 'terminal' { return windowOperationProfile(); }

async function ensureAgentMcpRouter(context: vscode.ExtensionContext): Promise<AgentHttpRouter> {
  if (!agentMcpModeEnabled) throw new Error('SAFS MCP 模式已弃用并停用，请使用 CLI。');
  if (!mcpRouter) {
    const token = await agentMcpToken(context);
    mcpRouter = new AgentHttpRouter(
      configuredMcpRouterPort(), token,
      { toolProfile: routerMcpToolProfile, forwardTimeoutMs: settings().get<number>('agentMcpTimeoutMs', 120_000),
        log: (message) => logBackendMessage('MCP HTTP Router', message), audit: auditMcpTool }
    );
    context.subscriptions.push({ dispose: () => void mcpRouter?.stop() });
  }
  await mcpRouter.start();
  return mcpRouter;
}

function auditMcpTool(entry: { toolName: string; input: Record<string, unknown>; agentName?: string }): void {
  void appendBackendToolLog(entry).catch((error) => bridgeOutput?.appendLine(`[MCP 工具日志] ${String(error)}`));
}


async function removeLegacyCliInstructions(localRoot: string): Promise<void> {
  // workspaceRoot uses URI path syntax; normalize to the native filesystem view.
  const nativeRoot = platformAdapter.kind === 'windows' && /^\/[A-Za-z]:/.test(localRoot)
    ? vscode.Uri.from({ scheme: 'file', path: localRoot }).fsPath : localRoot;
  await updateCliInstructions(path.dirname(nativeRoot));
}

function sshEndpointKey(host: HostConfig): string {
  return JSON.stringify([host.ip.toLowerCase(), host.port ?? 22, host.user, host.auth ?? '', host.private_key_path ?? '']);
}

async function ensureFolder(mount: MountConfig): Promise<RemoteFolder> {
  const config = await readConfig();
  const resolved = resolveMount(config, mount);
  const host = resolved.hostConfig;
  const endpointKey = sshEndpointKey(host);
  const existing = registry.get(mount.name);
  if (existing && existing.endpointKey === endpointKey) {
    bridgeOutput?.trace(`[SFTP] 复用挂载 ${mount.name}，remoteRoot=${existing.remoteRoot}`);
    await pool.get(existing.hostName);
    await restoreRemoteWorkspaceDisplayRoot(existing);
    refreshSafsEntryLabel();
    await removeLegacyCliInstructions(existing.workspaceRoot);
    return existing;
  }
  if (existing) {
    await pool.invalidate(existing.hostName);
    registry.delete(mount.name);
    bridgeOutput?.info(`[工作区] 连接参数已变化，重建挂载 ${mount.name}`);
  }
  agentTrace('SFTP', `开始连接挂载 ${mount.name}，host=${mount.host}`);
  requireConfiguredHostLogin(resolved.hostConfig);
  const session = await pool.get(resolved.hostConfig.name);
  refreshSafsEntryLabel();
  // Resolve the canonical path and inspect the directory.
  const { path: defaultRemotePath, stat } = await session.statResolved('.');
  if (stat.type !== 'directory') throw new Error(`远程路径不是目录：${defaultRemotePath}`);
  const remoteRoot = '/';
  const placeholder = await ensureAgentCwdPlaceholder(
    remoteRoot, vscodeContext.globalStorageUri.fsPath, mount.name,
    resolved.hostConfig.ip, resolved.hostConfig.user, resolved.hostConfig.port ?? 22
  );
  await removeLegacyCliInstructions(placeholder.localPath);
  const workspaceRoot = vscode.Uri.file(placeholder.localPath).path;
  // Preserve old home/configured-root URIs when existing windows and tabs restore.
  const legacyRoot = mount.remote_path === '.' ? defaultRemotePath
    : await session.realpath(mount.remote_path).catch(() => undefined);
  const legacyPath = (root: string) => vscode.Uri.file(legacyAgentCwdPath(
    root, vscodeContext.globalStorageUri.fsPath, resolved.hostConfig.ip, resolved.hostConfig.user
  )).path;
  const oldRoot = legacyPath('/');
  const oldHome = legacyRoot ? legacyPath(legacyRoot) : undefined;
  const folder: RemoteFolder = {
    endpointKey,
    mountName: mount.name, hostName: mount.host, remoteRoot, workspaceRoot, defaultRemotePath,
    legacyMappings: (resolved.hostConfig.port ?? 22) === 22 ? [
      { workspaceRoot: oldRoot, remoteRoot: '/' },
      ...(oldHome && oldHome !== oldRoot && legacyRoot ? [{ workspaceRoot: oldHome, remoteRoot: legacyRoot }] : [])
    ] : []
  };
  await ensureAgentCwdSubdirectory(placeholder.localPath, remoteRoot, defaultRemotePath);
  await restoreRemoteWorkspaceDisplayRoot(folder);
  registry.set(folder);
  agentTrace(
    'SFTP',
    `挂载 ${mount.name} 验证完成，remoteRoot=${remoteRoot}，stagingRoot=${placeholder.localPath}`
  );
  return folder;
}

function labeledUri(folder: RemoteFolder, uriPath: string): string {
  const host = lastReadConfig?.hosts.find(candidate => candidate.name === folder.hostName);
  const label = host ? remoteWorkspaceDisplayName(host, lastReadConfig?.host_aliases) : undefined;
  return remoteUri(folder.mountName, uriPath, label);
}

// IPC identity must be independent of the editor layout of the publishing window.
function agentRouteUri(folder: RemoteFolder, remotePath: string): string {
  return labeledUri(folder, placeholderPathForRemote(folder, remotePath));
}

function folderUri(folder: RemoteFolder, remotePath = folder.defaultRemotePath ?? folder.remoteRoot): string {
  if (folder.mixedRoot && isRemotePathInsideRoot(folder.mixedRoot, remotePath)) {
    return labeledUri(folder, remotePath);
  }
  const uriPath = folder.displayRoot && folder.displayRemoteRoot
    && isRemotePathInsideRoot(folder.displayRemoteRoot, remotePath)
    ? path.posix.join(folder.displayRoot, path.posix.relative(folder.displayRemoteRoot, remotePath))
    : workspacePathForRemote(folder, remotePath);
  return labeledUri(folder, uriPath);
}

function remoteWorkspaceDisplayName(
  host: HostConfig, aliases?: Record<string, string>
): string {
  const hostname = aliases?.[host.ip]?.trim() || host.ip;
  const account = host.user.trim() || 'default';
  return `${hostname}-${account}`.replace(/[\\/]/g, '_');
}

function displayMappingFromUri(uriPath: string, displayName: string): {
  displayRoot: string; remoteRoot: string; placeholderRoot: string;
} | undefined {
  const segments = uriPath.split('/').filter(Boolean);
  const marker = segments.lastIndexOf('.safs-root');
  if (marker < 1 || marker + 2 >= segments.length || segments.at(-1) !== displayName) return undefined;
  const encodedRoot = segments[marker + 1];
  if (!/^[A-Za-z0-9_-]+$/.test(encodedRoot)) return undefined;
  const remoteRoot = Buffer.from(encodedRoot, 'base64url').toString('utf8');
  if (!remoteRoot.startsWith('/') || path.posix.normalize(remoteRoot) !== remoteRoot) return undefined;
  return {
    displayRoot: `/${segments.slice(0, marker + 3).join('/')}`,
    remoteRoot,
    placeholderRoot: `/${segments.slice(0, marker).join('/')}`
  };
}

function setRemoteWorkspaceDisplayRoot(folder: RemoteFolder, remoteRoot: string): void {
  const placeholderRoot = placeholderPathForRemote(folder, remoteRoot);
  folder.displayRemoteRoot = remoteRoot;
  folder.displayRoot = placeholderRoot;
}

async function openRemoteWorkspace(
  folder: RemoteFolder, remotePath: string, options?: boolean | { forceReuseWindow: true },
  mixed = settings().get<string>('workspaceMode', 'mixed') === 'mixed'
): Promise<void> {
  let target: vscode.Uri;
  if (mixed) {
    const localRoot = await ensureAgentCwdSubdirectory(localRootForFolder(folder), folder.remoteRoot, remotePath);
    const remoteUri = vscode.Uri.parse(labeledUri(folder, remotePath)).toString();
    const file = await prepareMixedWorkspace({
      storage: vscodeContext.globalStorageUri.fsPath, localRoot, remoteUri, remotePath, mount: folder.mountName
    });
    target = vscode.Uri.file(file);
  } else target = vscode.Uri.parse(agentRouteUri(folder, remotePath));
  bridgeOutput?.info(`[工作区] 打开 ${target.toString()}`);
  await vscode.commands.executeCommand('vscode.openFolder', target, options);
}

async function restoreRemoteWorkspaceDisplayRoot(folder: RemoteFolder): Promise<void> {
  const candidate = (vscode.workspace.workspaceFolders ?? []).find(workspace => {
    if (workspace.uri.scheme !== remoteFileSystemScheme) return false;
    try { return parseRemoteUri(workspace.uri.toString()).mountName === folder.mountName; }
    catch { return false; }
  });
  const host = lastReadConfig?.hosts.find(item => item.name === folder.hostName);
  // A restored window can still reference a placeholder from the previous
  // port. Recover its remote directory from verified local metadata before
  // constructing the new endpoint's workspace URI.
  if (candidate && host) {
    const placeholderParent = path.join(os.homedir(), '.safs', 'remote_workspace');
    const mixed = managedMixedRoots();
    if (mixed && folder.mixedRoot === candidate.uri.path) return;
    const localPath = mixed?.local ?? vscode.Uri.from({ scheme: 'file', path: candidate.uri.path }).fsPath;
    const relative = path.relative(placeholderParent, localPath);
    if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
      const name = relative.split(path.sep)[0];
      const localRoot = path.join(placeholderParent, name);
      try {
        const record = JSON.parse(await readFile(path.join(localRoot, '.safs-placeholder.json'), 'utf8'));
        if (record.host === host.ip && record.user === host.user
          && Number.isInteger(record.port) && record.port > 0 && record.port <= 65535
          && typeof record.remoteRoot === 'string' && path.posix.isAbsolute(record.remoteRoot)
          && name === agentCwdDirectoryName(record.host, record.port, record.user, record.remoteRoot)) {
          const workspaceRoot = vscode.Uri.file(localRoot).path;
          if (mixed && record.remoteRoot === candidate.uri.path) {
            if (record.port !== (host.port ?? 22)) {
              await ensureAgentCwdSubdirectory(localRootForFolder(folder), folder.remoteRoot, record.remoteRoot);
            }
            folder.mixedRoot = record.remoteRoot;
            setRemoteWorkspaceDisplayRoot(folder, record.remoteRoot);
            return;
          }
          folder.legacyMappings = [...(folder.legacyMappings ?? []).filter(item => item.workspaceRoot !== workspaceRoot),
            { workspaceRoot, remoteRoot: record.remoteRoot }];
        }
      } catch { /* Missing or invalid metadata must not become a remote path mapping. */ }
    }
  }
  const displayName = host
    ? remoteWorkspaceDisplayName(host, lastReadConfig?.host_aliases)
    : folder.mountName.replace(/[\\/]/g, '_');
  const mapping = candidate && displayMappingFromUri(candidate.uri.path, displayName);
  if (mapping && placeholderPathForRemote(folder, mapping.remoteRoot) === mapping.placeholderRoot) {
    folder.legacyMappings = [
      ...(folder.legacyMappings ?? []).filter(item => item.workspaceRoot !== mapping.displayRoot),
      { workspaceRoot: mapping.displayRoot, remoteRoot: mapping.remoteRoot }
    ];
    setRemoteWorkspaceDisplayRoot(folder, mapping.remoteRoot);
    return;
  }
  const remembered = await readLastRemoteDirectory(localRootForFolder(folder));
  const remoteRoot = remembered ?? folder.defaultRemotePath ?? folder.remoteRoot;
  const previousDisplayRoot = path.posix.join(placeholderPathForRemote(folder, remoteRoot), displayName);
  if (candidate?.uri.path === previousDisplayRoot) {
    folder.legacyMappings = [
      ...(folder.legacyMappings ?? []).filter(item => item.workspaceRoot !== previousDisplayRoot),
      { workspaceRoot: previousDisplayRoot, remoteRoot }
    ];
  }
  setRemoteWorkspaceDisplayRoot(folder, remoteRoot);
}

function reportedRemoteTerminalCwd(
  terminal: vscode.Terminal,
  info: NonNullable<ReturnType<typeof managedRemoteTerminals.get>>
): string {
  // VS Code explicitly allows this URI to refer to another machine. In
  // particular, a remote shell may report `file:///remote/path` without a
  // hostname, so rejecting empty/local-looking authorities leaves the cwd
  // permanently stuck at the SSH terminal's startup directory after `cd`.
  const cwd = resolveRemoteTerminalCwdReport(terminal.shellIntegration?.cwd, info.remoteCwd);
  info.remoteCwd = cwd;
  return cwd;
}

function provideSafsTerminalLinks(
  context: vscode.TerminalLinkContext
): SafsTerminalLink[] {
  const info = managedRemoteTerminals.get(context.terminal);
  if (!info) return [];
  const folder = registry.get(info.mount.name);
  if (!folder) return [];
  const remoteCwd = reportedRemoteTerminalCwd(context.terminal, info);
  return findRemoteTerminalPaths(context.line).map((match) => {
    const remotePath = resolveRemoteTerminalPath(
      match.path, remoteCwd, folder.defaultRemotePath
    );
    const insideRoot = isRemotePathInsideRoot(folder.remoteRoot, remotePath);
    return {
      startIndex: match.startIndex,
      length: match.length,
      tooltip: insideRoot
        ? `打开远程路径 ${remotePath}${match.line ? `:${match.line}${
          match.column ? `:${match.column}` : ''
      }` : ''}`
        : `${remotePath} 超出挂载范围 ${folder.remoteRoot}，点击配置新的 SSH 挂载`,
      mountName: info.mount.name,
      remotePath,
      remoteRoot: folder.remoteRoot,
      ...(match.line ? { line: match.line } : {}),
      ...(match.column ? { column: match.column } : {})
    };
  });
}

async function openSafsTerminalRemotePath(
  folder: RemoteFolder, remotePath: string, line?: number, column?: number
): Promise<void> {
  const uri = vscode.Uri.parse(folderUri(folder, remotePath));
  const target = await notificationWindow.withProgress({
    location: vscode.ProgressLocation.Notification,
    title: `SAFS：正在读取远程路径 ${remotePath}`
  }, (_progress, token) => untilCancelled(token, async () => {
    const fileStat = await vscode.workspace.fs.stat(uri);
    if (token.isCancellationRequested) return undefined;
    if ((fileStat.type & vscode.FileType.Directory) !== 0) return 'directory' as const;
    return vscode.workspace.openTextDocument(uri);
  }));
  if (!target) return;
  if (target === 'directory') {
    const confirmed = await notificationWindow.showInformationMessage(
      `是否确认在新窗口打开远程目录？\n${remotePath}`,
      { modal: true }, '确认'
    );
    if (confirmed !== '确认') return;
    await openRemoteDirectory(uri);
    return;
  }
  const document = target;
  let selection: vscode.Range | undefined;
  if (line) {
    const targetLine = Math.min(line - 1, Math.max(document.lineCount - 1, 0));
    const targetColumn = Math.min(
      Math.max((column ?? 1) - 1, 0), document.lineAt(targetLine).text.length
    );
    const position = new vscode.Position(targetLine, targetColumn);
    selection = new vscode.Range(position, position);
  }
  await vscode.window.showTextDocument(document, { preview: true, selection });
}

async function handleSafsTerminalLink(link: SafsTerminalLink): Promise<void> {
  const currentRoot = registry.get(link.mountName)?.remoteRoot ?? link.remoteRoot;
  if (!isRemotePathInsideRoot(currentRoot, link.remotePath)) {
    bridgeOutput?.warn(
      `[终端链接] 路径超出挂载范围；path=${link.remotePath}；mount=${link.mountName}；root=${currentRoot}`
    );
    const selected = await notificationWindow.showWarningMessage(
      'SAFS：该远程路径超出当前挂载范围。',
      addTerminalLinkMountAction,
      openTerminalLinkConfigAction
    );
    if (selected === addTerminalLinkMountAction) {
      await vscode.commands.executeCommand(`${commandPrefix}.addHostAccount`);
    } else if (selected === openTerminalLinkConfigAction) {
      await vscode.commands.executeCommand(`${commandPrefix}.openConfig`);
    }
    return;
  }

  let folder = registry.get(link.mountName);
  if (!folder) {
    const config = await readConfig();
    const mount = config.mounts.find((candidate) => candidate.name === link.mountName);
    if (!mount) throw new Error(`远程挂载不存在：${link.mountName}`);
    folder = await ensureFolder(mount);
  }
  // Recheck against the live, server-resolved root in case the configuration
  // changed after the terminal printed this link.
  if (!isRemotePathInsideRoot(folder.remoteRoot, link.remotePath)) {
    throw new Error(`远程路径已超出挂载范围：${link.remotePath}`);
  }
  await openSafsTerminalRemotePath(folder, link.remotePath, link.line, link.column);
}

function localRootForFolder(folder: RemoteFolder): string {
  return vscode.Uri.from({ scheme: 'file', path: folder.workspaceRoot }).fsPath;
}

async function openDirectoryItem(requested: MountConfig): Promise<void> {
  const forwarding = vscodeContext.globalState
    .get<string[]>(aiForwardMountsKey, []).includes(requested.name);
  agentTrace('Open', `准备打开 ${requested.name}，Agent 转发=${forwarding ? '启用' : '关闭'}`);
  if (forwarding) {
    startAgentIpcRouterLeadership(vscodeContext);
    await ensureAgentIpcRouter(vscodeContext);
  }
  await openMountHome(() => notificationWindow.withProgress({
    location: vscode.ProgressLocation.Notification,
    title: 'SAFS：正在连接远程目录'
  }, async (progress, token) => {
    progress.report({ message: '正在验证远程目录…' });
    return credentialCancellation.run(token, () => untilCancelled(token, () => ensureFolder(requested)));
  }), async (folder, remoteDirectory, newWindow) => {
    await openRemoteWorkspace(folder, remoteDirectory, newWindow);
  });
}

interface SelectedRemoteDirectory {
  mount: MountConfig;
  folder: RemoteFolder;
  resolved: string;
  previousPath?: string;
}

async function selectedRemoteDirectoryPath(
  session: SftpSession, remotePath: string
): Promise<string> {
  const stat = await session.stat(remotePath);
  return stat.type === 'directory'
    ? path.posix.normalize(remotePath)
    : path.posix.dirname(remotePath);
}

/**
 * Resolve a directory inside the current SAFS mount, or let local/empty windows
 * choose a configured connection first.
 */
async function selectRemoteDirectory(
  mountPlaceHolder: string,
  action: '打开' | '切换',
  selectedUri?: vscode.Uri
): Promise<SelectedRemoteDirectory | undefined> {
  const config = await readConfig();
  const location = selectedUri
    ? parseRemoteUri(selectedUri.toString())
    : currentRemoteLocation();
  const mount = await selectDirectoryMount(config.mounts, location?.mountName, () => selectMount(mountPlaceHolder));
  if (!mount) return undefined;
  const folder = await notificationWindow.withProgress({
    location: vscode.ProgressLocation.Notification,
    title: action === '打开' ? 'SAFS：正在打开远程目录' : 'SAFS：正在切换远程目录'
  }, async (progress, token) => {
    progress.report({ message: '正在连接并验证远程目录…' });
    return credentialCancellation.run(token, () => untilCancelled(token, () => ensureFolder(mount!)));
  });
  if (!folder) return undefined;
  const session = await pool.get(folder.hostName);
  const selectedPath = selectedUri
    ? remotePathForUri(folder, location!.remotePath)
    : location?.remotePath;
  const currentPath = location?.mountName === mount.name
    ? selectedPath!
    : folder.defaultRemotePath ?? folder.remoteRoot;
  const candidate = selectedUri
    ? await selectedRemoteDirectoryPath(session, selectedPath!)
    : await (async () => {
      const requested = await promptRemoteDirectory(
        session, folder.remoteRoot, currentPath,
        `${action}远程目录：${mountConnectionLabel(resolveMount(config, mount).hostConfig, config.host_aliases)}`
      );
      if (requested === undefined) return undefined;
      return requested.trim().startsWith('/')
        ? path.posix.normalize(requested.trim())
        : path.posix.resolve(currentPath, requested.trim());
    })();
  if (candidate === undefined) return undefined;
  if (!isRemotePathInsideRoot(folder.remoteRoot, candidate)) {
    throw new Error(`远程目录必须位于挂载根目录 ${folder.remoteRoot} 内`);
  }
  const resolved = await resolveRemoteDirectory(session, folder.remoteRoot, candidate);
  return { mount, folder, resolved, previousPath: selectedPath };
}

async function navigateRemoteDirectory(action: '打开' | '切换', selectedUri?: vscode.Uri): Promise<void> {
  await openSelectedDirectory(
    action,
    (placeholder, mode) => selectRemoteDirectory(placeholder, mode, selectedUri),
    async ({ mount, folder, resolved, previousPath }) => {
      if (action === '打开') {
        const forwarding = vscodeContext.globalState
          .get<string[]>(aiForwardMountsKey, []).includes(mount.name);
        agentTrace('Open', `准备在新窗口打开 ${mount.name}:${resolved}，Agent 转发=${forwarding ? '启用' : '关闭'}`);
        if (forwarding) {
          startAgentIpcRouterLeadership(vscodeContext);
          await ensureAgentIpcRouter(vscodeContext);
        }
      }
      const localRoot = localRootForFolder(folder);
      await ensureAgentCwdSubdirectory(localRoot, folder.remoteRoot, resolved);
      await writeLastRemoteDirectory(localRoot, folder.remoteRoot, resolved);
      setRemoteWorkspaceDisplayRoot(folder, resolved);
      await recordDirectoryHistory(vscodeContext, mount.name, resolved);
      agentTrace('Open', action === '打开' ? `创建新窗口打开远程目录：${resolved}`
        : `切换远程目录：${previousPath ?? '<local>'} -> ${resolved}`);
    },
    ({ folder, resolved }, newWindow) => openRemoteWorkspace(folder, resolved, newWindow)
  );
}

async function openRemoteDirectory(selectedUri?: vscode.Uri): Promise<void> {
  await navigateRemoteDirectory('打开', selectedUri);
}

async function switchRemoteDirectory(selectedUri?: vscode.Uri): Promise<void> {
  await navigateRemoteDirectory('切换', selectedUri);
}

/** Derive the checkout directory without letting a URL become a local path. */
export function gitCloneDirectoryName(repositoryUrl: string): string {
  const clean = repositoryUrl.trim().replace(/[?#].*$/, '').replace(/[\\/]+$/, '');
  const leaf = clean.slice(Math.max(clean.lastIndexOf('/'), clean.lastIndexOf(':')) + 1)
    .replace(/\.git$/i, '');
  const safe = leaf.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/[. ]+$/, '');
  return safe || 'repository';
}

function remoteGitCloneTransport(mountName: string, session: SftpSession, root: string): CloneTransport {
  return {
        root,
        realpath: (remote, signal) => session.realpath(remote, signal),
        run: (command, signal) => executeRemoteGitCommand(vscodeContext, mountName, root, command, signal),
        upload: async (source, remote, signal) => {
          const target = await session.writeFileStream(remote, { create: true, overwrite: false, mode: 0o600 }, signal);
          await pipeStreams(createReadStream(source), target, { signal });
        },
        remove: remote => session.deleteFile(remote, AbortSignal.timeout(10_000)),
        publish: async (source, destination, signal) => {
          signal?.throwIfAborted();
          if (session.transport !== 'scp') {
            await session.rename(source, destination, false, signal);
            return;
          }
          const result = await executeRemoteGitCommand(vscodeContext, mountName, root,
            `mv -nT -- ${shellQuote(source)} ${shellQuote(destination)} && test ! -e ${shellQuote(source)}`, signal);
          if (result.exitCode !== 0) throw new Error(result.stderr || '无法发布克隆目录，目标可能已存在。');
        }
      };
}

async function setupRemoteGit(input: {
  mode: 'init' | 'clone'; target: string; name: string; email: string; url: string; directory: string;
}, signal: AbortSignal, report: (message: string) => void): Promise<void> {
  const workspace = vscode.workspace.workspaceFolders?.find(folder => folder.uri.scheme === remoteFileSystemScheme
    && folder.uri.toString() === input.target);
  if (!workspace) throw new Error('远程工作区已关闭，请重新打开。');
  const location = parseRemoteUri(workspace.uri.toString());
  const { folder } = await mountAndFolder(location.mountName);
  const session = await pool.get(folder.hostName, signal);
  const root = await session.realpath(remotePathForUri(folder, location.remotePath), signal);
  const transport = remoteGitCloneTransport(location.mountName, session, root);
  const identity = validateGitIdentity(input);
  if (input.mode === 'init') {
    report('正在初始化远程 Git 仓库…');
    await initializeRemoteGit(transport, identity, signal);
  } else {
    await cloneThroughLocalGit(transport, { ...identity, directory: input.directory }, {
      storagePath: path.join(vscodeContext.globalStorageUri.fsPath, 'git-clone'),
      local: localGitRunner(settings().get<string>('git.localPath', 'git')),
      signal, report
    });
  }
}

/** Clone locally, transfer Git objects and check out remotely, preserving repository file types. */
async function cloneGitRepository(): Promise<void> {
  const repositoryUrl = await input({
    title: '克隆 Git 仓库',
    prompt: 'Git 仓库地址',
    placeHolder: '例如 git@github.com:owner/repository.git',
    validateInput: required('Git 仓库地址')
  });
  if (repositoryUrl === undefined) return;
  const mount = await selectMount('选择要克隆到的远程连接');
  if (!mount) return;
  const folder = await ensureFolder(mount);
  const session = await pool.get(folder.hostName);
  const defaultDirectory = await session.realpath('.');
  const picked = await promptRemoteDirectory(
    session, folder.remoteRoot, defaultDirectory,
    '克隆 Git 仓库：选择远程目标父目录'
  );
  if (!picked) return;
  const parentDir = picked.startsWith('/')
    ? path.posix.normalize(picked)
    : path.posix.resolve(defaultDirectory, picked);
  if (!isRemotePathInsideRoot(folder.remoteRoot, parentDir)) {
    throw new Error(`远程目录必须位于挂载根目录 ${folder.remoteRoot} 内`);
  }
  const resolvedParent = await session.realpath(parentDir);
  const repositoryName = gitCloneDirectoryName(repositoryUrl);
  const remoteRepository = path.posix.join(resolvedParent, repositoryName);
  try {
    await session.stat(remoteRepository);
    throw new Error(`远程目标已存在：${remoteRepository}。请选择其他目录或先处理已有目录。`);
  } catch (error) {
    if (!isMissingRemoteError(error)) throw error;
  }

  const local = localGitRunner(settings().get<string>('git.localPath', 'git'));
  const name = await input({ title: '克隆仓库提交身份（1/2）', prompt: 'Git 用户名，仅保存到新仓库',
    value: (await local(['config', '--get', 'user.name']).catch(() => '')).trim(), validateInput: required('Git 用户名') });
  if (name === undefined) return;
  const email = await input({ title: '克隆仓库提交身份（2/2）', prompt: 'Git 邮箱，仅保存到新仓库',
    value: (await local(['config', '--get', 'user.email']).catch(() => '')).trim(),
    validateInput: value => /^[^\s@<>]+@[^\s@<>]+$/.test(value.trim()) ? undefined : '请输入有效邮箱' });
  if (email === undefined) return;
  const identity = validateGitIdentity({ name, email, url: repositoryUrl });
  await notificationWindow.withProgress({
    location: vscode.ProgressLocation.Notification, title: 'SAFS：通过本地 Git 克隆仓库'
  }, async (progress, token) => {
    const controller = new AbortController();
    const cancelled = token.onCancellationRequested(() => controller.abort());
    try {
      await cloneThroughLocalGit(remoteGitCloneTransport(mount.name, session, resolvedParent), { ...identity, directory: repositoryName }, {
        storagePath: path.join(vscodeContext.globalStorageUri.fsPath, 'git-clone'),
        local, signal: controller.signal, report: message => progress.report({ message })
      });
    } finally { cancelled.dispose(); }
  });

  await recordDirectoryHistory(vscodeContext, mount.name, remoteRepository);
  handleNotification(notificationWindow.showInformationMessage(
    `SAFS：Git 仓库已克隆到 ${mount.name}:${remoteRepository}`,
    '切换到此目录', '在新窗口打开'
  ), async action => {
  const localRoot = localRootForFolder(folder);
  await ensureAgentCwdSubdirectory(localRoot, folder.remoteRoot, remoteRepository);
  await writeLastRemoteDirectory(localRoot, folder.remoteRoot, remoteRepository);
  setRemoteWorkspaceDisplayRoot(folder, remoteRepository);
  await openRemoteWorkspace(folder, remoteRepository, action === '在新窗口打开');
  }, error => logAsyncFailure('打开克隆目录失败', error));
}

async function promptRemoteDirectory(
  session: import('./ssh2/session').SftpSession,
  remoteRoot: string,
  currentPath: string,
  title: string
): Promise<string | undefined> {
  const picker = vscode.window.createQuickPick<vscode.QuickPickItem>();
  picker.title = title;
  picker.placeholder = `输入路径，Tab 补全，回车进入`;
  picker.value = currentPath.endsWith('/') ? currentPath : `${currentPath}/`;
  // No items => no dropdown; completion is driven by the Tab keybinding.
  picker.items = [];
  picker.buttons = [{ iconPath: new vscode.ThemeIcon('close'), tooltip: '取消' }];
  const state: DirectoryPickerState = { picker, session, remoteRoot, currentPath };
  activeDirectoryPicker = state;
  void vscode.commands.executeCommand('setContext', directoryPickerContextKey, true);
  return new Promise<string | undefined>((resolve) => {
    let accepted = false;
    picker.onDidAccept(() => {
      accepted = true;
      const value = picker.value;
      clearActiveDirectoryPicker(state);
      picker.hide();
      resolve(value);
    });
    picker.onDidTriggerButton(() => picker.hide());
    picker.onDidHide(() => {
      clearActiveDirectoryPicker(state);
      picker.dispose();
      if (!accepted) resolve(undefined);
    });
    picker.show();
  });
}

// ---- Tab completion for the directory picker ----

const directoryPickerContextKey = 'safs.directoryPickerVisible';

interface DirectoryPickerState {
  picker: vscode.QuickPick<vscode.QuickPickItem>;
  session: import('./ssh2/session').SftpSession;
  remoteRoot: string;
  currentPath: string;
}

let activeDirectoryPicker: DirectoryPickerState | undefined;

function clearActiveDirectoryPicker(state: DirectoryPickerState): void {
  if (activeDirectoryPicker === state) {
    activeDirectoryPicker = undefined;
    void vscode.commands.executeCommand('setContext', directoryPickerContextKey, false);
  }
}

function commonPrefix(names: string[]): string {
  let prefix = names[0] ?? '';
  for (const name of names.slice(1)) {
    let i = 0;
    while (i < prefix.length && i < name.length && prefix[i] === name[i]) i++;
    prefix = prefix.slice(0, i);
    if (!prefix) break;
  }
  return prefix;
}

async function completeRemoteDirectory(): Promise<void> {
  const state = activeDirectoryPicker;
  if (!state) return;
  const { picker, session, remoteRoot, currentPath } = state;
  const typed = picker.value.trim();
  const absolute = typed.startsWith('/')
    ? path.posix.normalize(typed)
    : path.posix.resolve(currentPath, typed || '.');
  if (!isRemotePathInsideRoot(remoteRoot, absolute)) return;
  const [parent, base] = typed.endsWith('/') || absolute === remoteRoot
    ? [absolute, '']
    : [path.posix.dirname(absolute), path.posix.basename(absolute)];
  try {
    const entries = (await session.readDirectory(parent))
      .filter((entry) => entry.type === 'directory' || entry.type === 'symbolic-link')
      .map((entry) => entry.name)
      .sort((left, right) => left.localeCompare(right));
    if (activeDirectoryPicker !== state || picker.value.trim() !== typed) return;
    if (base) {
      const matches = entries.filter((name) => name.startsWith(base));
      if (matches.length === 1) {
        picker.value = `${parent}/${matches[0]}/`;
      } else if (matches.length > 1) {
        const common = commonPrefix(matches);
        picker.value = common.length > base.length
          ? `${parent}/${common}`
          : `${parent}/${matches[0]}/`;
      }
    } else if (entries.length > 0) {
      picker.value = `${parent}/${entries[0]}/`;
    }
  } catch {
    // Completion is best-effort; ignore remote failures.
  }
}

/**
 * Returns the remote directory containing the currently open remote file of
 * the given mount, or undefined when none is active. No waiting: if the
 * terminal opens before the restored file tab is active, the live-sync
 * listener moves the terminal there once the editor becomes active.
 */
async function activeRemoteFileDirectory(mountName: string): Promise<string | undefined> {
  const editor = vscode.window.activeTextEditor
    ?? vscode.window.visibleTextEditors.find(
      (candidate) => candidate.document.uri.scheme === remoteFileSystemScheme
        || candidate.document.uri.scheme === 'file'
    );
  const uri = editor?.document.uri;
  if (!uri) return undefined;
  const location = terminalRemoteLocationForUri(uri);
  return location?.mountName === mountName
    ? path.posix.dirname(location.remotePath)
    : undefined;
}

/** 把远程 URI 或同步镜像中的本地文件统一解析为远程位置。 */
function terminalRemoteLocationForUri(
  uri: vscode.Uri
): { mountName: string; remotePath: string } | undefined {
  if (uri.scheme === remoteFileSystemScheme) {
    try {
      const location = parseRemoteUri(uri.toString());
      const folder = registry.get(location.mountName);
      if (!folder) return undefined;
      return {
        mountName: location.mountName,
        remotePath: remotePathForUri(folder, location.remotePath)
      };
    } catch {
      return undefined;
    }
  }
  if (uri.scheme !== 'file') return undefined;
  return syncedRemoteLocation(uri.fsPath);
}

/**
 * Metadata for the remote file or synchronized local mirror file currently
 * open in the active editor (falling back to the first matching visible
 * editor), or null when none is active. Computed live on every call.
 * The remote stat is best-effort: a file deleted on the remote still resolves
 * with exists=false so callers can distinguish "file gone" from "no active
 * file". `mountName` optionally filters to one mount (the active file of any
 * other mount is never reported).
 */
async function activeRemoteFile(mountName?: string): Promise<{
  mountName: string;
  path: string;
  relative: string;
  size: number | null;
  modified: number | null;
  dirty: boolean;
  exists: boolean;
} | null> {
  const editor = vscode.window.activeTextEditor
    ?? vscode.window.visibleTextEditors.find(
      (candidate) => candidate.document.uri.scheme === remoteFileSystemScheme
        || candidate.document.uri.scheme === 'file'
    );
  const uri = editor?.document.uri;
  if (!uri) return null;
  const location = terminalRemoteLocationForUri(uri);
  if (!location) return null;
  if (mountName && location.mountName !== mountName) return null;
  let folder = registry.get(location.mountName);
  if (!folder) {
    const config = await readConfig();
    const mount = config.mounts.find((candidate) => candidate.name === location.mountName);
    if (!mount) return null;
    folder = await ensureFolder(mount);
  }
  const filePath = location.remotePath;
  const relative = path.posix.relative(folder.remoteRoot, filePath);
  // 活动编辑器 URI 理论上必在挂载根内；防御性校验，避免越界路径泄漏。
  if (relative === '..' || relative.startsWith('../') || path.posix.isAbsolute(relative)) {
    return null;
  }
  let stat: { size: number; mtime: number } | undefined;
  try {
    const value = await (await pool.get(folder.hostName)).stat(filePath);
    if (value.type === 'file') stat = { size: value.size, mtime: value.mtime };
  } catch {
    // The file may have been deleted remotely; report exists=false.
  }
  return {
    mountName: folder.mountName,
    path: filePath,
    relative,
    size: stat?.size ?? null,
    modified: stat?.mtime ?? null,
    dirty: editor?.document.isDirty ?? false,
    exists: stat !== undefined
  };
}

/**
 * Live-sync: when the active editor switches to a remote file, send `cd` to
 * every managed terminal of that mount so the terminal follows the file's
 * directory (only when the directory actually changed, to avoid noise).
 */
async function syncTerminalToActiveFile(uri: vscode.Uri): Promise<void> {
  try {
    const location = terminalRemoteLocationForUri(uri);
    if (!location) return;
    const fileDir = path.posix.dirname(location.remotePath);
    const restoreFollow = restoredFileSyncPending.has(location.mountName);
    const follows = settings().get<boolean>('terminalFollowsActiveFile', false)
      || restoreFollow;
    if (!follows) return;
    let synced = false;
    for (const [terminal, info] of managedRemoteTerminals) {
      if (info.mount.name !== location.mountName || info.remoteCwd === fileDir) continue;
      info.remoteCwd = fileDir;
      if (info.pty) {
        // 内置终端：shell 通道就绪前入队，就绪后补发，避免 cd 被丢弃。
        info.pty.sendInput(`cd -- ${shellQuote(fileDir)}\r`);
      } else {
        terminal.sendText(`cd -- ${shellQuote(fileDir)}`, true);
      }
      synced = true;
    }
    // 只有真正把终端移过去后才消费重开标志；否则（终端尚未创建等时序）
    // 保留标志，等待下一次文件激活或延迟补检。
    if (synced) restoredFileSyncPending.delete(location.mountName);
  } catch (error) {
    logAsyncFailure('终端目录跟随失败', error);
  }
}

/** 非阻塞延迟补检：覆盖“文件标签页先激活、终端后创建”的时序窗口。 */
function deferRestoreFollow(mountName: string): void {
  setTimeout(() => {
    void (async () => {
      if (!restoredFileSyncPending.has(mountName)) return;
      const uri = vscode.window.activeTextEditor?.document.uri;
      if (uri?.scheme === remoteFileSystemScheme || uri?.scheme === 'file') {
        await syncTerminalToActiveFile(uri);
      }
    })();
  }, 1500);
}

// ---- 可视化同步：远程 ↔ 本地镜像 ----

/**
 * 「SAFS：同步到本地」：远程目录/文件 → 本地镜像。
 *
 * 首次等价于"可视化下载 + 建立持续双向同步"：选本地父目录，镜像到
 * `<所选目录>/<远程名>`，首次基线把远程整棵拉下来，之后持续双向增量同步。
 * 同步过的目录（历史列表里的条目）再次执行时弹窗提示，可打开本地副本或重新同步。
 */
async function syncToLocal(uri?: vscode.Uri): Promise<void> {
  const resolvedUri = uri && uri.scheme === remoteFileSystemScheme
    ? uri
    : vscode.window.activeTextEditor?.document.uri;
  if (!resolvedUri || resolvedUri.scheme !== remoteFileSystemScheme) {
    throw new Error('请先在远程文件/目录上右键使用“SAFS：同步到本地”');
  }
  const location = parseRemoteUri(resolvedUri.toString());
  const folder = registry.get(location.mountName);
  if (!folder) throw new Error(`远程挂载未连接：${location.mountName}`);
  const remotePath = remotePathForUri(folder, location.remotePath);
  const manager = syncManager;
  if (!manager) throw new Error('远程同步尚未就绪');
  const known = await knownSyncForRemote(location.mountName, remotePath);
  if (known) {
    bridgeOutput?.info(
      `[同步] 该目录同步过或正在同步；mount=${location.mountName}；path=${remotePath}`
    );
    await handleRepeatSync(promptRepeatSync(known.localDir, known.running), {
      open: () => openLocalMirror(known.localDir),
      missingMirror: () => { void notificationWindow.showWarningMessage(`SAFS：本地副本已不存在：${known.localDir}`); },
      stop: () => stopSync(location.mountName, remotePath),
      resync: async () => {
        const resetLocalOnFirstSync = await confirmInitialSyncTarget(known.localDir);
        if (resetLocalOnFirstSync === undefined) return;
        await startSyncMirror(manager, {
          mountName: location.mountName, remotePath, localDir: known.localDir, resetLocalOnFirstSync
        });
      }
    });
    return;
  }
  const picked = await vscode.window.showOpenDialog({
    title: '选择同步目标目录',
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: '选择目录',
    // 固定打开用户家目录。
    defaultUri: vscode.Uri.file(os.homedir())
  });
  if (!picked || picked.length === 0) return;
  // 本地目标：远程目录 → 所选目录下的同名子目录；远程文件 → 同名文件。
  const baseName = path.posix.basename(remotePath);
  const localTarget = path.join(picked[0].fsPath, baseName);
  // 同一个本地目录只能当一个远程目录的镜像（与「同步到远程」对称）。
  const claimed = await findSyncedDirectoryByLocal(vscodeContext, localTarget);
  if (claimed && (claimed.entry.mountName !== location.mountName
    || claimed.entry.remotePath !== remotePath)) {
    const choice = await notificationWindow.showWarningMessage(
      `SAFS：本地目录 ${localTarget} 已用于同步 ${claimed.entry.mountName}:${claimed.entry.remotePath}。`
      + '请另选一个本地目录，或先删除对应的历史条目。',
      { modal: true },
      '打开副本'
    );
    if (choice === '打开副本') await openLocalMirror(claimed.entry.localDir);
    return;
  }
  await startDownloadMirror(
    () => confirmInitialSyncTarget(localTarget),
    resetLocalOnFirstSync => startSyncMirror(manager, {
      mountName: location.mountName, remotePath, localDir: localTarget, resetLocalOnFirstSync
    })
  );
}

/**
 * 「SAFS：同步到远程」：本地目录 → 远程镜像。
 *
 * 首次等价于"可视化上传 + 建立持续双向同步"：选远程目录，本地目录整棵上传到
 * `<所选目录>/<本地目录名>`，再以刚上传的远程状态作为基线开启双向同步
 * （不会把刚上传的内容重复下载回来，远程独有的内容仍会补齐到本地）。
 */
async function syncToRemote(uri?: vscode.Uri): Promise<void> {
  const localFolder = await resolveLocalSyncFolder(uri);
  if (!localFolder) throw new Error('请先在本地文件夹上右键使用“SAFS：可视化同步”');
  const manager = syncManager;
  if (!manager) throw new Error('远程同步尚未就绪');
  const synced = await knownSyncForLocal(localFolder);
  if (synced) {
    bridgeOutput?.info(
      `[同步] 本地目录同步过或正在同步；local=${localFolder}；`
      + `remote=${synced.entry.mountName}:${synced.entry.remotePath}`
    );
    if (synced.covering) {
      // 命中的是父目录的镜像：已经被同步覆盖，不重复建立嵌套任务。
      const choice = await notificationWindow.showInformationMessage(
        `SAFS：该目录已包含在同步镜像 ${synced.entry.localDir} 中`
        + `（↔ ${synced.entry.mountName}:${synced.entry.remotePath}）。`,
        '打开副本'
      );
      if (choice === '打开副本') await openLocalMirror(localFolder);
      return;
    }
    await handleRepeatSync(promptRepeatSync(synced.entry.localDir, synced.running), {
      open: () => openLocalMirror(synced.entry.localDir),
      missingMirror: () => { void notificationWindow.showWarningMessage(`SAFS：本地副本已不存在：${synced.entry.localDir}`); },
      stop: () => stopSync(synced.entry.mountName, synced.entry.remotePath),
      resync: async () => {
        await syncLocalTreeToRemote(
          manager, localFolder, synced.entry.mountName,
          path.posix.dirname(synced.entry.remotePath)
        );
      }
    });
    return;
  }
  const config = await readConfig();
  const mount = await selectMount('选择要同步到的远程连接');
  if (!mount) return;
  const resolved = resolveMount(config, mount);
  requireConfiguredHostLogin(resolved.hostConfig);
  const session = await pool.get(resolved.hostConfig.name);
  const defaultDirectory = await session.realpath('.');
  const picked = await promptRemoteDirectory(
    session, '/', defaultDirectory,
    `同步到远程：选择 "${path.basename(localFolder)}" 上传到的远程目录`
  );
  if (!picked) return;
  const parentDir = path.posix.normalize(
    picked.startsWith('/') ? picked : path.posix.join(defaultDirectory, picked)
  );
  await syncLocalTreeToRemote(manager, localFolder, mount.name, parentDir);
}

/**
 * 本地侧首次同步：整棵上传（= 可视化上传），再以刚上传的远程状态为基线开启
 * 双向同步。与"可视化上传"一致，本地目录整棵落在所选远程目录下（两侧同名）。
 */
async function syncLocalTreeToRemote(
  manager: RemoteSyncManager, localDir: string, mountName: string, parentDir: string
): Promise<boolean> {
  const config = await readConfig();
  const mount = config.mounts.find((candidate) => candidate.name === mountName);
  if (!mount) throw new Error(`远程目录配置不存在：${mountName}`);
  const resolved = resolveMount(config, mount);
  requireConfiguredHostLogin(resolved.hostConfig);
  const remotePath = path.posix.join(parentDir, path.basename(localDir));
  // 同一个远程目录只能配一个本地副本：已经配给别的本地目录时不直接接管，
  // 否则会把在跑的同步任务悄悄换成本地目录。
  const paired = await knownSyncForRemote(mountName, remotePath);
  if (paired && path.resolve(paired.localDir) !== path.resolve(localDir)) {
    bridgeOutput?.info(
      `[同步] 远程目录已配对；mount=${mountName}；remote=${remotePath}；paired=${paired.localDir}`
    );
    const buttons = paired.running ? ['打开副本', '停止同步', '取消'] : ['打开副本', '取消'];
    const choice = await notificationWindow.showWarningMessage(
      `SAFS：远程目录 ${remotePath} 已与本地目录 ${paired.localDir} 同步。`
      + '同一个远程目录只能配一个本地副本；要改配对请先删除对应的历史条目。',
      { modal: true },
      ...buttons
    );
    if (choice === '打开副本') {
      if (!await openLocalMirror(paired.localDir)) {
        void notificationWindow.showWarningMessage(`SAFS：本地副本已不存在：${paired.localDir}`);
      }
    } else if (choice === '停止同步') {
      await stopSync(mountName, remotePath);
    }
    return false;
  }
  bridgeOutput?.info(
    `[同步] 本地侧发起；mount=${mountName}；remote=${remotePath}；local=${localDir}`
  );
  const started = await startUploadedMirror(
    () => visualUpload([vscode.Uri.file(localDir)], mountName, parentDir),
    // Use the uploaded state as the baseline, so sync downloads only remote additions.
    async () => scanRemote(await pool.get(resolved.hostConfig.name), remotePath),
    fingerprintLines => startSyncMirror(manager, { mountName, remotePath, localDir, fingerprintLines }, true)
  );
  if (!started) return false;
  await openLocalMirror(localDir);
  return true;
}

/** 建立/恢复同步任务；只有真正同步完成才写入历史列表与配对表。 */
async function startSyncMirror(
  manager: RemoteSyncManager, task: RemoteSyncTask, remoteDirection = false
): Promise<boolean> {
  return startAndRecordSyncMirror({
    clearReady: () => syncCoordinator?.clearReady(task.mountName, task.remotePath, task.localDir),
    clearStop: () => syncCoordinator?.clearStop(task.mountName, task.remotePath),
    start: () => startRemoteSyncWithProgress(manager, task, remoteDirection),
    recordHistory: () => recordDirectoryHistory(vscodeContext, task.mountName, task.remotePath),
    recordPair: () => recordSyncedDirectory(vscodeContext, {
      mountName: task.mountName, remotePath: task.remotePath, localDir: task.localDir
    }),
    refresh: refreshTree
  });
}

/** 该远程目录是否同步过/正在同步：配对表为准，重载恢复的旧任务兜底。 */
async function knownSyncForRemote(
  mountName: string, remotePath: string
): Promise<{ localDir: string; running: boolean } | undefined> {
  const running = syncManager?.list().find(
    (task) => task.mountName === mountName && task.remotePath === remotePath
  );
  const synced = syncedDirectoryFor(vscodeContext, mountName, remotePath);
  const localDir = synced?.localDir ?? running?.localDir;
  return localDir ? { localDir, running: running !== undefined } : undefined;
}

/** 该本地目录是否同步过/正在同步：配对表为准，重载恢复的旧任务兜底。 */
async function knownSyncForLocal(
  localDir: string
): Promise<{ entry: SyncedDirectory; running: boolean; covering: boolean } | undefined> {
  const synced = await findSyncedDirectoryByLocal(vscodeContext, localDir);
  const task = syncTaskForLocalPath(localDir);
  if (!synced && !task) return undefined;
  if (synced) {
    return { ...synced, running: syncManager?.has(synced.entry.mountName, synced.entry.remotePath) ?? false };
  }
  return {
    entry: { mountName: task!.mountName, remotePath: task!.remotePath, localDir: task!.localDir },
    running: true,
    covering: path.resolve(task!.localDir) !== path.resolve(localDir)
  };
}

/**
 * 重复同步提示：同一个目录"执行一次就行"。本地副本还在时提供打开副本；
 * 同步仍在进行时提供停止同步（模态弹窗按 ESC 即取消）。
 */
async function promptRepeatSync(
  localDir: string, running: boolean
): Promise<'open' | 'resync' | 'stop' | 'cancel'> {
  return showRepeatSyncPrompt(localDir, running, (message, options, ...buttons) =>
    notificationWindow.showInformationMessage(message, options, ...buttons)
  );
}

/** 打开同步目录的本地副本；目录已不存在时返回 false，由调用方回退到远程。 */
async function openLocalMirror(localDir: string): Promise<boolean> {
  if (!await stat(localDir).catch(() => undefined)) return false;
  await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(localDir), true);
  return true;
}

/** 停止并清理一个同步任务（远程侧与本地侧入口共用）。 */
async function stopSync(mountName: string, remotePath: string): Promise<void> {
  const existingTask = syncManager?.list().find(
    (task) => task.mountName === mountName && task.remotePath === remotePath
  );
  await syncCoordinator?.requestStop(mountName, remotePath);
  if (existingTask) {
    await syncCoordinator?.clearReady(mountName, remotePath, existingTask.localDir);
  }
  syncManager?.remove(mountName, remotePath);
  // A non-owner only removes its local task; also remove the persisted entry
  // before refreshing, otherwise historySyncTask falls back to the old record.
  const storedTasks = vscodeContext.globalState.get<RemoteSyncTask[]>(syncTasksKey, []);
  await vscodeContext.globalState.update(syncTasksKey, storedTasks.filter(
    (task) => task.mountName !== mountName || task.remotePath !== remotePath
  ));
  refreshTree();
  await updateSyncStatusBar();
}

/** 解析本地同步目标：右键目录取自身，右键文件取所在目录。 */
async function resolveLocalSyncFolder(uri?: vscode.Uri): Promise<string | undefined> {
  const active = uri ? undefined : vscode.window.activeTextEditor?.document.uri;
  const candidate = uri?.scheme === 'file' ? uri.fsPath
    : active?.scheme === 'file' ? active.fsPath : undefined;
  if (!candidate) return undefined;
  const candidateStat = await stat(candidate).catch(() => undefined);
  if (candidateStat?.isDirectory()) return candidate;
  return candidateStat?.isFile() ? path.dirname(candidate) : undefined;
}

async function confirmInitialSyncTarget(localDir: string): Promise<boolean | undefined> {
  const targetStat = await stat(localDir).catch(() => undefined);
  if (!targetStat) return false;
  const hasContent = !targetStat.isDirectory() || (await readdir(localDir)).length > 0;
  if (!hasContent) return false;
  const choice = await notificationWindow.showWarningMessage(
    `本地目标 ${localDir} 已有内容。首次同步将以远程目录为准，删除本地独有内容并覆盖同名文件。是否继续？`,
    { modal: true },
    '继续同步'
  );
  return choice === '继续同步' ? true : undefined;
}

async function enableHistorySync(item: HistoryItem): Promise<void> {
  if (historySyncTask(item)) return;
  const confirmed = await notificationWindow.showInformationMessage(
    `确认将远程目录 ${item.path}/ 同步到本地以提升 VS Code 插件兼容性？`,
    { modal: true },
    '开启同步'
  );
  if (confirmed !== '开启同步') return;
  const manager = syncManager;
  if (!manager) throw new Error('远程同步尚未就绪');
  // 同步过的目录已经记住本地副本，不再让用户重复挑一遍目录。
  const synced = syncedDirectoryFor(vscodeContext, item.mountName, item.path);
  let localDir = synced?.localDir;
  if (!localDir) {
    const picked = await vscode.window.showOpenDialog({
      title: '选择同步目标目录',
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: '选择目录',
      defaultUri: vscode.Uri.file(os.homedir())
    });
    if (!picked?.length) return;
    localDir = path.join(picked[0].fsPath, path.posix.basename(item.path));
  }
  const resetLocalOnFirstSync = await confirmInitialSyncTarget(localDir);
  if (resetLocalOnFirstSync === undefined) return;
  await startSyncMirror(manager, {
    mountName: item.mountName, remotePath: item.path, localDir, resetLocalOnFirstSync
  });
}

/** 「关闭本地同步」：停止并清理该条目的同步任务（与其它入口共用 stopSync）。 */
async function disableHistorySync(item: HistoryItem): Promise<void> {
  await stopSync(item.mountName, item.path);
}

// ---- SAFS：可视化下载（大文件流式 + 进度 + 可取消） ----

function formatDownloadBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

/** Keep the result visible after the transient progress notification closes. */
function showTransferCompleted(message: string): void {
  bridgeOutput?.appendLine(`[传输完成] ${message}`);
  const operation = message.split('：', 1)[0] || '传输完成';
  void notificationWindow.showInformationMessage(`SAFS：${operation}。`);
}

async function startRemoteSyncWithProgress(
  manager: RemoteSyncManager, task: RemoteSyncTask, remoteDirection = false
): Promise<boolean> {
  bridgeOutput?.info(
    `[同步] 开始；mount=${task.mountName}；remote=${task.remotePath}；local=${task.localDir}`
  );
  return notificationWindow.withProgress({
    location: vscode.ProgressLocation.Notification,
    // 两个方向共用这套流程，标题按方向给（保持字面量，通知标题必须是短常量）。
    title: remoteDirection ? 'SAFS：正在同步到远程' : 'SAFS：正在同步到本地'
  }, async (progress, token) => {
    const controller = new AbortController();
    const cancellation = token.onCancellationRequested(() => controller.abort());
    let reportedPercent = 0;
    progress.report({ message: '正在扫描远程目录…' });
    try {
      try {
        await manager.add(task, {
          signal: controller.signal,
          onProgress: (state) => {
            if (state.discovering) {
              progress.report({
                message: `已完成 ${state.completedFiles}/${state.totalFiles} 个 · ${
                  formatDownloadBytes(state.transferredBytes)
                }`
              });
              return;
            }
            if (state.phase === 'scanning') {
              progress.report({ message: '正在统计文件数量和大小…' });
              return;
            }
            const percent = state.totalBytes > 0
              ? Math.min(100, state.transferredBytes / state.totalBytes * 100)
              : state.totalFiles > 0
                ? state.completedFiles / state.totalFiles * 100
                : 100;
            const increment = Math.max(0, percent - reportedPercent);
            reportedPercent = Math.max(reportedPercent, percent);
            progress.report({
              message: `${state.completedFiles}/${state.totalFiles} 个文件 · ${
                formatDownloadBytes(state.transferredBytes)
              }/${formatDownloadBytes(state.totalBytes)}（${Math.floor(percent)}%）`,
              increment
            });
          }
        });
      } catch (error) {
        manager.remove(task.mountName, task.remotePath);
        throw error;
      }
      // add() can return while an exponential retry is scheduled. Keep the
      // progress operation and the enabled tree state pending until the first
      // baseline succeeds or all initial attempts have failed.
      while (!manager.isReady(task.mountName, task.remotePath)
        && manager.has(task.mountName, task.remotePath)) {
        if (controller.signal.aborted) {
          manager.remove(task.mountName, task.remotePath);
          break;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 150));
      }
      if (controller.signal.aborted) {
        await syncCoordinator?.requestStop(task.mountName, task.remotePath);
        manager.remove(task.mountName, task.remotePath);
        bridgeOutput?.appendLine(`[同步取消] ${task.mountName}:${task.remotePath}`);
        void notificationWindow.showInformationMessage('SAFS：同步已取消。');
        return false;
      }
      if (!manager.isReady(task.mountName, task.remotePath)) {
        bridgeOutput?.appendLine(`[同步失败] ${task.mountName}:${task.remotePath}；已回退同步开关`);
        void notificationWindow.showWarningMessage('SAFS：初始同步失败，已关闭同步。请检查连接后重试。');
        return false;
      }
      const files = (task.fingerprintLines ?? []).filter((line) => line.startsWith('f:'));
      const bytes = files.reduce((sum, line) => {
        const fields = line.split(':');
        return sum + Number(fields.at(-2) ?? 0);
      }, 0);
      showTransferCompleted(
        `初始同步完成：${path.posix.basename(task.remotePath)} · 镜像 ${files.length} 个文件，${formatDownloadBytes(bytes)} → ${task.localDir}；双向自动同步已开启。`
      );
      return true;
    } finally {
      cancellation.dispose();
    }
  });
}

async function visualDownload(
  uri?: vscode.Uri, forcedLocalPath?: string, transferTimeoutMs?: number,
  secureLocalRoot?: string
): Promise<boolean> {
  const resolvedUri = uri && uri.scheme === remoteFileSystemScheme
    ? uri
    : vscode.window.activeTextEditor?.document.uri;
  if (!resolvedUri || resolvedUri.scheme !== remoteFileSystemScheme) {
    throw new Error('请先在远程文件/目录上右键使用"SAFS：可视化下载"');
  }
  const location = parseRemoteUri(resolvedUri.toString());
  const folder = registry.get(location.mountName);
  if (!folder) throw new Error(`远程挂载未连接：${location.mountName}`);
  const remotePath = remotePathForUri(folder, location.remotePath);
  bridgeOutput?.info(`[下载] 准备；remote=${remotePath}`);
  const pendingTarget = forcedLocalPath ?? '待选择目标';
  const prepared = await withTransferProgress('SAFS：正在准备下载', remotePath, pendingTarget, async (_progress, token) => {
    const controller = new AbortController();
    const cancellation = token.onCancellationRequested(() => controller.abort());
    let timedOut = false;
    const timeout = transferTimeoutMs && transferTimeoutMs > 0
      ? setTimeout(() => { timedOut = true; controller.abort(); }, transferTimeoutMs)
      : undefined;
    try {
      const session = await pool.get(folder.hostName, controller.signal);
      const stat = await session.stat(remotePath, controller.signal);
      return controller.signal.aborted ? undefined : { session, stat };
    } catch (error) {
      if (controller.signal.aborted) {
        if (timedOut) throw new Error(`文件传输超时（${transferTimeoutMs}ms）`);
        return undefined;
      }
      throw error;
    } finally {
      if (timeout) clearTimeout(timeout);
      cancellation.dispose();
    }
  });
  if (!prepared) return false;
  const { session, stat } = prepared;
  if (stat.type === 'directory') {
    return downloadRemoteDirectory(
      session, remotePath, forcedLocalPath, transferTimeoutMs, secureLocalRoot
    );
  }
  return downloadRemoteFile(
    session, remotePath,
    { size: stat.size, mtimeMs: stat.mtime, permissions: stat.permissions },
    forcedLocalPath, transferTimeoutMs
  );
}

async function downloadRemoteFile(
  session: SftpSession, remotePath: string,
  remote: { size: number; mtimeMs: number; permissions?: number },
  forcedLocalPath?: string, transferTimeoutMs?: number
): Promise<boolean> {
  const baseName = path.posix.basename(remotePath);
  const target = forcedLocalPath ?? (await vscode.window.showSaveDialog({
    title: 'SAFS：下载到',
    defaultUri: vscode.Uri.file(path.join(os.homedir(), baseName)),
    saveLabel: '下载'
  }))?.fsPath;
  if (!target) return false;
  if (forcedLocalPath !== undefined) {
    return transferRemoteFileToLocal(session, remotePath, remote, target, transferTimeoutMs);
  }
  return withLocalDownloadLease(target, canonicalTarget =>
    transferRemoteFileToLocal(session, remotePath, remote, canonicalTarget, transferTimeoutMs)
  );
}

async function transferRemoteFileToLocal(
  session: SftpSession, remotePath: string,
  remote: { size: number; mtimeMs: number; permissions?: number },
  target: string, transferTimeoutMs: number | undefined, quiet = false
): Promise<boolean> {
  const totalBytes = remote.size;
  const baseName = path.posix.basename(remotePath);
  const partPath = localTransferTempPath(target);
  return withTransferProgress('SAFS：正在下载文件', remotePath, target, async (progress, token) => {
    const controller = new AbortController();
    const onCancelled = token.onCancellationRequested(() => controller.abort());
    let timedOut = false;
    const timeout = transferTimeoutMs && transferTimeoutMs > 0
      ? setTimeout(() => { timedOut = true; controller.abort(); }, transferTimeoutMs)
      : undefined;
    let cumulative = 0;
    progress.report({
      message: `0/1 个文件 · ${formatDownloadBytes(cumulative)} / ${formatDownloadBytes(totalBytes)}`
    });
    try {
      const source = await session.readFileStream(remotePath, controller.signal);
      await writeStreamToFile(source, partPath, {
        onDelta: (delta) => {
          cumulative += delta;
          progress.report({
            message: totalBytes > 0
              ? `0/1 个文件 · ${formatDownloadBytes(cumulative)} / ${formatDownloadBytes(totalBytes)}`
              : `0/1 个文件 · ${formatDownloadBytes(cumulative)}`,
            increment: totalBytes > 0 ? delta / totalBytes * 100 : undefined
          });
        },
        signal: controller.signal
      });
      // 先落最终位置再报完成：rename 失败不应该说「完成」。
      await commitDownloadPart({
        partPath,
        target,
        renamePart: rename,
        permissions: remote.permissions,
        log: (message) => bridgeOutput?.appendLine(message)
      });
      progress.report({
        message: `完成：${formatDownloadBytes(totalBytes)}`,
        increment: totalBytes > 0 ? 100 - cumulative / totalBytes * 100 : undefined
      });
      if (!quiet) bridgeOutput?.appendLine(`[传输完成] 下载完成：${baseName} · 1 个文件，${formatDownloadBytes(cumulative)} → ${target}`);
      return true;
    } catch (error) {
      await rm(partPath, { force: true }).catch(() => undefined);
      if (controller.signal.aborted) {
        if (timedOut) throw new Error(`文件传输超时（${transferTimeoutMs}ms）`);
        bridgeOutput?.appendLine(`[下载取消] ${remotePath}`);
        void notificationWindow.showInformationMessage('SAFS：下载已取消，未完成文件已清理。');
        return false;
      }
      throw error;
    } finally {
      if (timeout) clearTimeout(timeout);
      onCancelled.dispose();
    }
  });
}

async function downloadRemoteDirectory(
  session: SftpSession, remotePath: string, forcedLocalPath?: string,
  transferTimeoutMs?: number, secureLocalRoot?: string, requireRegularEntries = false, quiet = false
): Promise<boolean> {
  const baseName = path.posix.basename(remotePath);
  let targetRoot = forcedLocalPath;
  if (!targetRoot) {
    const picked = await vscode.window.showOpenDialog({
      title: 'SAFS：选择下载目标目录',
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: '下载到这里',
      defaultUri: vscode.Uri.file(os.homedir())
    });
    if (!picked || picked.length === 0) return false;
    targetRoot = path.join(picked[0].fsPath, baseName);
  }
  const selectedTargetRoot = targetRoot;
  bridgeOutput?.info(`[目录下载] remote=${remotePath}；local=${selectedTargetRoot}`);
  return withTransferProgress('SAFS：正在下载目录', remotePath, selectedTargetRoot, async (progress, token) => {
    const controller = new AbortController();
    const onCancelled = token.onCancellationRequested(() => controller.abort());
    let timedOut = false;
    const timeout = transferTimeoutMs && transferTimeoutMs > 0
      ? setTimeout(() => { timedOut = true; controller.abort(); }, transferTimeoutMs)
      : undefined;
    let lastReportAt = 0;
    progress.report({ message: '0 个文件 · 0 B' });
    try {
      // Bound concurrency and apply backpressure while discovering the tree.
      const result = await downloadRemoteDirectoryTree({
        session,
        remoteRoot: remotePath,
        localRoot: selectedTargetRoot,
        concurrency: 4,
        signal: controller.signal,
        secureLocalRoot,
        requireRegularEntries,
        onProgress: (state) => {
          const now = Date.now();
          if (lastReportAt > 0 && now - lastReportAt < 100) return;
          lastReportAt = now;
          progress.report({
            message: `${
              state.completedFiles
            }/${state.discoveredFiles} 个文件 · ${
              formatDownloadBytes(state.transferredBytes)
            }/${formatDownloadBytes(state.discoveredBytes)}`
          });
        },
        log: (message) => bridgeOutput?.appendLine(message)
      });
      progress.report({
        message: `完成：${result.files} 个文件（${
          formatDownloadBytes(result.transferredBytes)
        }）`
      });
      if (!quiet) bridgeOutput?.appendLine(`[传输完成] 目录下载完成：${baseName} · ${result.files} 个文件，${formatDownloadBytes(result.transferredBytes)} → ${selectedTargetRoot}`);
      return true;
    } catch (error) {
      if (controller.signal.aborted) {
        if (timedOut) throw new Error(`文件传输超时（${transferTimeoutMs}ms）`);
        bridgeOutput?.appendLine(`[目录下载取消] ${remotePath}；已完成文件保留`);
        void notificationWindow.showInformationMessage('SAFS：目录下载已取消，已完成文件已保留。');
        return false;
      }
      throw error;
    } finally {
      if (timeout) clearTimeout(timeout);
      onCancelled.dispose();
    }
  });
}

// ---- SAFS：可视化上传（本地 → 远程，流式 + 进度 + 可取消） ----

async function visualUpload(
  resources: vscode.Uri[], forcedMountName?: string, forcedTargetDir?: string,
  secureWorkspaceRoot?: string, transferTimeoutMs?: number
): Promise<boolean> {
  const sources = await collectUploadSources(resources);
  if (sources.length === 0) return false;
  // 第一步：选择远程挂载（来自 ~/.safs/config.json，无需打开远程目录）。
  const config = await readConfig();
  const mount = forcedMountName
    ? config.mounts.find((candidate) => candidate.name === forcedMountName)
    : await selectMount('选择要上传到的远程连接');
  if (forcedMountName && !mount) throw new Error(`远程目录不存在：${forcedMountName}`);
  if (!mount) return false;
  const resolved = resolveMount(config, mount);
  requireConfiguredHostLogin(resolved.hostConfig);
  const session = await pool.get(resolved.hostConfig.name);
  const remoteRoot = '/';
  const defaultDirectory = await session.realpath('.');
  // 第二步：选择/输入远程目标目录（Tab 补全、回车确认）。
  const picked = forcedTargetDir
    ?? await promptRemoteDirectory(
      session, remoteRoot, defaultDirectory,
      `上传文件：选择远程目标目录（${mountConnectionLabel(resolved.hostConfig, config.host_aliases)}）`
    );
  if (!picked) return false;
  const targetDir = picked.startsWith('/') ? picked : path.posix.join(defaultDirectory, picked);
  bridgeOutput?.info(`[上传] mount=${mount.name}；target=${targetDir}`);
  return withTransferProgress('SAFS：正在上传文件', sources.join('、'), `${mount.name}:${targetDir}`, async (progress, token) => {
    const controller = new AbortController();
    const onCancelled = token.onCancellationRequested(() => controller.abort());
    let timedOut = false;
    const timeout = transferTimeoutMs && transferTimeoutMs > 0
      ? setTimeout(() => { timedOut = true; controller.abort(); }, transferTimeoutMs)
      : undefined;
    let lastReport = 0;
    progress.report({ message: '0 个文件 · 0 B' });
    try {
      const result = await uploadRemoteTree({
        session, sources, targetDir, signal: controller.signal,
        verifyFile: secureWorkspaceRoot
          ? (remote) => verifyRemoteTransferFileDestination(session, secureWorkspaceRoot, remote)
          : undefined,
        log: (message) => bridgeOutput?.appendLine(message),
        onProgress: (state) => {
          const now = Date.now();
          if (now - lastReport < 100) return;
          lastReport = now;
          progress.report({
            message: `${state.completed}/${state.discovered} 个文件 · ${
              formatDownloadBytes(state.bytes)
            }/${formatDownloadBytes(state.discoveredBytes)}`
          });
        }
      });
      progress.report({
        message: `完成：${result.completed} 个文件（${formatDownloadBytes(result.bytes)}）`
      });
      bridgeOutput?.appendLine(`[传输完成] 上传完成：${result.completed} 个文件，${formatDownloadBytes(result.bytes)} → ${mount.name}:${targetDir}`);
      return true;
    } catch (error) {
      if (controller.signal.aborted) {
        if (timedOut) throw new Error(`文件传输超时（${transferTimeoutMs}ms）`);
        bridgeOutput?.appendLine(`[上传取消] ${mount.name}:${targetDir}；已完成文件保留`);
        void notificationWindow.showInformationMessage('SAFS：上传已取消，未完成文件已清理。');
        return false;
      }
      throw error;
    } finally {
      if (timeout) clearTimeout(timeout);
      onCancelled.dispose();
    }
  });
}

/** 收集上传源：右键传入的本地 URI，或命令面板调用时弹文件选择器。 */
async function collectUploadSources(resources: vscode.Uri[]): Promise<string[]> {
  const paths = resources
    .filter((uri) => uri && uri.scheme === 'file')
    .map((uri) => uri.fsPath);
  if (paths.length > 0) return paths;
  const picked = await vscode.window.showOpenDialog({
    title: 'SAFS：选择要上传的文件/目录',
    canSelectFiles: true,
    canSelectFolders: true,
    canSelectMany: true,
    openLabel: '选择上传',
    defaultUri: vscode.Uri.file(os.homedir())
  });
  return picked?.map((uri) => uri.fsPath) ?? [];
}

function currentRemoteLocation(): { mountName: string; remotePath: string } | undefined {
  const resolveLocation = (location: { mountName: string; remotePath: string }) => {
    const folder = registry.get(location.mountName);
    if (!folder || !isWorkspaceUriPath(folder, location.remotePath)) {
      return undefined;
    }
    return { ...location, remotePath: remotePathForUri(folder, location.remotePath) };
  };
  const workspace = vscode.workspace.workspaceFolders?.find(
    (folder) => folder.uri.scheme === remoteFileSystemScheme
  );
  if (workspace) return resolveLocation(parseRemoteUri(workspace.uri.toString()));
  // 同步镜像是 file:// 工作区，但语义上仍绑定到对应的远程目录。
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    if (folder.uri.scheme !== 'file') continue;
    const location = syncedRemoteLocation(folder.uri.fsPath);
    if (location) return location;
  }
  const active = vscode.window.activeTextEditor?.document.uri;
  if (active?.scheme === remoteFileSystemScheme) {
    return resolveLocation(parseRemoteUri(active.toString()));
  }
  if (active?.scheme === 'file') return syncedRemoteLocation(active.fsPath);
  return undefined;
}

function hasRemoteWorkspaceContext(): boolean {
  return (vscode.workspace.workspaceFolders ?? []).some((folder) => {
    if (folder.uri.scheme === remoteFileSystemScheme) return true;
    return folder.uri.scheme === 'file' && syncedRemoteLocation(folder.uri.fsPath) !== undefined;
  });
}

function isRemoteDirectoryUnavailable(error: unknown): boolean {
  const value = error as NodeJS.ErrnoException | undefined;
  const message = error instanceof Error ? error.message : String(error);
  return value?.code === 'EACCES' || value?.code === 'EPERM'
    || /permission denied|access denied|no such file|not a directory|远程目录.*(?:不存在|无权限|不是目录)/i
      .test(message);
}

async function ensureRemoteTerminalDirectory(
  folder: RemoteFolder, remoteCwd: string
): Promise<void> {
  const session = await pool.get(folder.hostName);
  const resolved = await session.realpath(remoteCwd);
  if (!isRemotePathInsideRoot(folder.remoteRoot, resolved)) {
    throw new Error(`远程终端目录超出挂载范围：${resolved}`);
  }
  const stat = await session.stat(resolved);
  if (stat.type !== 'directory') {
    throw new Error(`远程终端路径不是目录：${resolved}`);
  }
}

function activeAgentCommandTerminal(): vscode.Terminal | undefined {
  if (backgroundAgentScope.getStore()) return undefined;
  const terminal = agentCommandTerminal;
  return (!hasRemoteWorkspaceContext() || agentTerminalDirectMode)
    && terminal && agentCommandTerminalCwd
    && managedRemoteTerminals.has(terminal) ? terminal : undefined;
}

// ---- openTerminal (aligned with main) ----

function agentCommandTerminalState(): {
  enabled: boolean; mode?: 'workspace' | 'terminal'; label?: string;
  workspaceContext: boolean; workspaceMode: 'workspace' | 'terminalDirect';
} {
  const workspaceContext = hasRemoteWorkspaceContext();
  const workspaceMode = !workspaceContext || agentTerminalDirectMode
    ? 'terminalDirect' : 'workspace';
  if (workspaceContext && !agentTerminalDirectMode) {
    return { enabled: false, mode: 'workspace', workspaceContext, workspaceMode };
  }
  const terminal = agentCommandTerminal;
  const info = terminal ? managedRemoteTerminals.get(terminal) : undefined;
  if (!terminal || !info || !agentCommandTerminalCwd) {
    return workspaceContext
      ? { enabled: false, mode: 'workspace', workspaceContext, workspaceMode }
      : { enabled: false, workspaceContext, workspaceMode };
  }
  return {
    enabled: true,
    mode: 'terminal',
    label: `${terminal.name} · ${agentCommandTerminalCwd}`,
    workspaceContext,
    workspaceMode
  };
}

async function refreshAgentCommandTerminalState(): Promise<void> {
  await agentActivityView?.updateTerminalTarget();
}

let forwardingRecoveryRunning = false;
let forwardingRecoveryError: { mountName: string; message: string } | undefined;

function activityForwardingPreview(): AgentTerminalTargetState {
  const state = { ...agentCommandTerminalState(), interface: agentInterface() };
  const location = hasRemoteWorkspaceContext() ? currentRemoteLocation() : undefined;
  const terminal = activeAgentCommandTerminal();
  const info = terminal ? managedRemoteTerminals.get(terminal) : undefined;
  const mountName = info?.mount.name ?? location?.mountName;
  if (!mountName) return { ...state, availability: 'disabled', detail: '请打开远程目录或启用终端转发' };
  const mount = lastReadConfig?.mounts.find((candidate) => candidate.name === mountName);
  const host = mount && lastReadConfig ? resolveMount(lastReadConfig, mount).hostConfig : undefined;
  const label = [host ? lastReadConfig?.host_aliases?.[host.ip] ?? host.ip : mountName,
    host?.user, terminal ? agentCommandTerminalCwd : location?.remotePath].filter(Boolean).join(' → ');
  return { ...state, label, availability: 'checking', detail: '正在检查转发状态' };
}

async function activityForwardingState(): Promise<AgentTerminalTargetState> {
  const terminalState = { ...agentCommandTerminalState(), interface: agentInterface() };
  const location = hasRemoteWorkspaceContext() ? currentRemoteLocation() : undefined;
  const terminal = activeAgentCommandTerminal();
  const info = terminal ? managedRemoteTerminals.get(terminal) : undefined;
  const mountName = info?.mount.name ?? location?.mountName;
  if (!mountName) return { ...terminalState, availability: 'disabled', detail: '请打开 SAFS 远程目录或终端' };
  const state: AgentTerminalTargetState = { ...terminalState };
  try {
    const config = await readConfig();
    const mount = config.mounts.find((candidate) => candidate.name === mountName);
    if (!mount) throw new Error('远程连接配置不存在');
    const host = resolveMount(config, mount).hostConfig;
    state.label = [config.host_aliases?.[host.ip] ?? host.ip, host.user,
      terminal ? agentCommandTerminalCwd : location?.remotePath].filter(Boolean).join(' → ');
    const enabled = vscodeContext.globalState.get<string[]>(aiForwardMountsKey, []).includes(mountName);
    if (forwardingRecoveryRunning || (cliEnabled() && (ipcRouterStart || ipcRouterCreation))) {
      return { ...state, availability: 'checking', detail: '正在准备 Agent 转发' };
    }
    if (!enabled) return { ...state, availability: 'disabled' };
    if (!cliEnabled()) {
      if (!mcpRouter || !await mcpRouter.healthy()) throw new Error('MCP HTTP 路由服务尚未就绪');
      if ((!hasRemoteWorkspaceContext() && !terminal) || !mcpServer?.running) throw new Error('MCP 窗口服务尚未就绪');
      return { ...state, availability: 'ready', detail: 'MCP HTTP 转发服务正常' };
    }
    if (forwardingRecoveryError?.mountName === mountName) throw new Error(forwardingRecoveryError.message);
    if (cliEnabled()) {
      if (cliSetupError) throw new Error(cliSetupError);
      const executable = globalNodeCli(os.homedir(), process.platform);
      const matches = await nodeCliMatchesBundle(
        executable, process.platform, path.join(vscodeContext.extensionPath, 'dist', 'safs-cli.js')
      );
      const skill = globalNodeCliSkill(os.homedir());
      await Promise.all([
        access(path.join(skill, 'SKILL.md')), access(path.join(skill, 'references', 'commands.md'))
      ]).catch(() => { throw new Error('CLI Skill 缺失，请修复 CLI'); });
      if (!matches) return { ...state, availability: 'error', detail: 'CLI 缺失或版本需要更新', recoveryLabel: '修复 CLI' };
      const connection = await readFile(nodeCliConnectionPath(executable), 'utf8')
        .then((content) => {
          try { return JSON.parse(content); } catch { return undefined; }
        }).catch(() => undefined);
      if (connection?.version !== 2 || connection.socketPath !== ipcRouter?.socketPath) {
        return { ...state, availability: 'error', detail: 'CLI 连接配置需要更新', recoveryLabel: '修复 CLI' };
      }
    }
    if (!backend?.running || backendBoundMountName !== mountName) {
      throw new Error('当前窗口的转发服务尚未就绪');
    }
    if (!ipcRouter || !await ipcRouter.healthy()) throw new Error('本地转发连接不可用');
    return { ...state, availability: 'ready', detail: '本地转发服务正常；远程连接将在操作时验证' };
  } catch (error) {
    return { ...state, availability: 'error',
      detail: redactSensitiveText(error instanceof Error ? error.message : String(error)),
      recoveryLabel: cliEnabled() ? '修复并重试' : '重试连接' };
  }
}

async function recoverActivityForwarding(): Promise<void> {
  if (forwardingRecoveryRunning) return;
  const location = hasRemoteWorkspaceContext() ? currentRemoteLocation() : undefined;
  const terminal = activeAgentCommandTerminal();
  const info = terminal ? managedRemoteTerminals.get(terminal) : undefined;
  const mountName = info?.mount.name ?? location?.mountName;
  if (!mountName) return;
  forwardingRecoveryRunning = true;
  forwardingRecoveryError = undefined;
  try {
    await refreshAgentCommandTerminalState();
    const config = await readConfig();
    const mount = config.mounts.find((candidate) => candidate.name === mountName);
    if (!mount) throw new Error('远程连接配置不存在');
    const enabled = vscodeContext.globalState.get<string[]>(aiForwardMountsKey, []).includes(mountName);
    if (!enabled) {
      await setAiForwardEnabled(mount, true);
    } else {
      await configureAgentInterface(vscodeContext, true);
    }
    await ensureFolder(mount);
    if (cliEnabled()) {
      startAgentIpcRouterLeadership(vscodeContext);
      await ensureAgentIpcRouter(vscodeContext);
      await ensureAgentBackendServer(vscodeContext);
      await publishAgentWorkspace(vscodeContext);
    } else {
      await ensureAgentMcpRouter(vscodeContext);
      await ensureAgentMcpServer(vscodeContext);
      await publishMcpWorkspace(vscodeContext);
    }
  } catch (error) {
    forwardingRecoveryError = { mountName, message: redactSensitiveText(error instanceof Error ? error.message : String(error)) };
    logAsyncFailure('恢复 Agent 转发失败', error);
  } finally {
    forwardingRecoveryRunning = false;
    await refreshAgentCommandTerminalState();
  }
}

async function openAgentTerminalDirectory(): Promise<void> {
  const terminal = activeAgentCommandTerminal();
  const info = terminal ? managedRemoteTerminals.get(terminal) : undefined;
  if (!terminal || !info) return;
  await openTerminalDirectory({
    probe: () => probeAgentCommandTerminalCwd(terminal, info, true),
    publish: async (cwd) => {
      info.remoteCwd = cwd;
      await applyAgentCommandTerminalCwd(terminal, cwd, true);
    },
    resolve: async (cwd) => {
      const folder = await ensureFolder(info.mount);
      const session = await pool.get(folder.hostName);
      return { folder, resolved: await resolveRemoteDirectory(session, folder.remoteRoot, cwd) };
    },
    remember: async ({ folder, resolved }) => {
      const localRoot = localRootForFolder(folder);
      await ensureAgentCwdSubdirectory(localRoot, folder.remoteRoot, resolved);
      await writeLastRemoteDirectory(localRoot, folder.remoteRoot, resolved);
      setRemoteWorkspaceDisplayRoot(folder, resolved);
      await recordDirectoryHistory(vscodeContext, info.mount.name, resolved);
    },
    open: ({ folder, resolved }, options) => openRemoteWorkspace(folder, resolved, options)
  });
}

async function applyAgentCommandTerminalCwd(
  terminal: vscode.Terminal, cwd: string, forcePublish = false
): Promise<void> {
  if (terminal !== agentCommandTerminal || !path.posix.isAbsolute(cwd)) return;
  const normalized = path.posix.normalize(cwd);
  const info = managedRemoteTerminals.get(terminal);
  if (!info || path.posix.normalize(info.remoteCwd) !== normalized) return;
  const changed = normalized !== agentCommandTerminalCwd;
  if (!changed && !forcePublish) return;
  agentCommandTerminalCwd = normalized;
  await refreshAgentCommandTerminalState();
  await publishAgentWorkspace(vscodeContext);
  if (changed) {
    bridgeOutput?.info(`[Agent 终端转发] 工作区已刷新：${terminal.name}；cwd=${normalized}`);
  }
}

function queueAgentCommandTerminalRefresh(
  terminal: vscode.Terminal, cwd: string, forcePublish = false
): void {
  const operation = agentCommandTerminalRefresh.catch(() => undefined).then(
    () => applyAgentCommandTerminalCwd(terminal, cwd, forcePublish)
  );
  agentCommandTerminalRefresh = operation;
  void operation.catch((error) => logAsyncFailure('终端模式工作区刷新失败', error));
}

async function setAgentCommandTerminalMode(enabled: boolean): Promise<void> {
  if (!enabled) {
    if (!agentCommandTerminal) return;
    const name = agentCommandTerminal.name;
    agentCommandTerminal = undefined;
    agentCommandTerminalCwd = undefined;
    agentTerminalDirectMode = false;
    agentActivityStore?.interruptRunning('终端模式已关闭，Agent 任务已中断');
    await refreshAgentCommandTerminalState();
    await publishAgentWorkspace(vscodeContext);
    bridgeOutput?.info(`[Agent 终端转发] 已停止使用 ${name}`);
    bridgeOutput?.info('[Agent 转发] 已切换到工作区模式，Agent 工具已恢复。');
    return;
  }
  const terminal = vscode.window.activeTerminal;
  const info = terminal ? managedRemoteTerminals.get(terminal) : undefined;
  if (!terminal || !info) {
    void notificationWindow.showWarningMessage('SAFS：请先聚焦一个已连接的 SAFS 远程终端。');
    return;
  }
  const location = hasRemoteWorkspaceContext() ? currentRemoteLocation() : undefined;
  if (location && !agentTerminalDirectMode) {
    await refreshAgentCommandTerminalState();
    return;
  }
  if (!info.pty && !terminal.shellIntegration) {
    void notificationWindow.showWarningMessage(
      'SAFS：终端缺少命令集成，无法安全转发。'
    );
    return;
  }
  const refreshingSelectedTerminal = agentCommandTerminalState().enabled
    && agentCommandTerminal === terminal;
  if (!refreshingSelectedTerminal && !agentTerminalDirectMode) {
    const confirmed = await notificationWindow.showWarningMessage(
      `Agent 命令将显示在“${terminal.name}”中，并继承该终端当前的用户权限和环境。` +
        '开启后 CLI 只放行 safs exec；所有 SAFS 文件、搜索和传输操作都会关闭。',
      { modal: true },
      '切换到终端模式'
    );
    if (confirmed !== '切换到终端模式') return;
  }
  await enableAgentCommandTerminal(terminal, info, refreshingSelectedTerminal);
}

async function setWorkspaceAgentMode(mode: 'workspace' | 'terminalDirect'): Promise<void> {
  if (mode === 'workspace') {
    agentTerminalDirectMode = false;
    await setAgentCommandTerminalMode(false);
    await refreshAgentCommandTerminalState();
    return;
  }
  const previous = agentTerminalDirectMode;
  agentTerminalDirectMode = true;
  await setAgentCommandTerminalMode(true);
  if (!agentCommandTerminalState().enabled) {
    agentTerminalDirectMode = previous;
    await refreshAgentCommandTerminalState();
  }
}

async function enableAgentCommandTerminal(
  terminal: vscode.Terminal,
  info: NonNullable<ReturnType<typeof managedRemoteTerminals.get>>,
  forceProbe = false
): Promise<void> {
  let terminalCwd: string;
  try {
    // 再次点击终端模式＝强制向终端转发 pwd，实测 sudo/su 后的工作区。
    terminalCwd = await probeAgentCommandTerminalCwd(terminal, info, forceProbe);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    bridgeOutput?.error(`[Agent 终端转发] 无法确定终端目录：${detail}`);
    void notificationWindow.showErrorMessage(`SAFS：无法确定当前终端目录：${detail}`);
    return;
  }
  agentCommandTerminal = terminal;
  agentCommandTerminalCwd = terminalCwd;
  info.remoteCwd = terminalCwd;
  await refreshAgentCommandTerminalState();
  await publishAgentWorkspace(vscodeContext);
  const action = forceProbe ? '已刷新终端专用模式' : '已启用终端专用模式';
  bridgeOutput?.warn(`[Agent 终端转发] ${action}：${terminal.name}；mount=${
    info.mount.name
  }；cwd=${terminalCwd}`);
  terminal.show(false);
}

async function prepareOpenedTerminalForAgent(
  terminal: vscode.Terminal,
  info: NonNullable<ReturnType<typeof managedRemoteTerminals.get>>
): Promise<void> {
  if (!hasRemoteWorkspaceContext()) {
    await enableAgentCommandTerminal(terminal, info);
  } else {
    await refreshAgentCommandTerminalState();
  }
  const forwarding = vscodeContext.globalState
    .get<string[]>(aiForwardMountsKey, []).includes(info.mount.name);
  if (!forwarding) return;
  startAgentIpcRouterLeadership(vscodeContext);
  await ensureAgentIpcRouter(vscodeContext);
  await ensureAgentBackendServer(vscodeContext);
  await publishAgentWorkspace(vscodeContext);
}

async function executeWithTerminalShellIntegration(
  terminal: vscode.Terminal, command: string, remoteCwd: string | undefined,
  signal: AbortSignal | undefined, maxOutputBytes: number
): Promise<SshCommandResult> {
  const integration = terminal.shellIntegration;
  if (!integration) {
    throw new Error('所选 SAFS 终端的 Shell Integration 已失效，请停止终端转发或重新选择');
  }
  const executionId = randomBytes(12).toString('hex');
  const plan = terminalForwardingCommand(command, remoteCwd, executionId);
  const capture = new TerminalCommandOutputCapture(
    plan.startMarker, plan.endMarkerPrefix, maxOutputBytes
  );
  if (signal?.aborted) throw new Error('Remote terminal command was cancelled');
  return new Promise<SshCommandResult>((resolve, reject) => {
    let settled = false;
    const finish = (result?: SshCommandResult, error?: Error) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', abort);
      if (error) reject(error);
      else if (result) resolve(result);
    };
    const abort = () => {
      terminal.sendText('\x03', false);
      finish(undefined, new Error('Remote terminal command was cancelled'));
    };
    signal?.addEventListener('abort', abort, { once: true });
    let execution: vscode.TerminalShellExecution;
    try {
      execution = integration.executeCommand(plan.commandLine);
    } catch (error) {
      finish(undefined, error instanceof Error ? error : new Error(String(error)));
      return;
    }
    void (async () => {
      try {
        for await (const data of execution.read()) {
          const result = capture.push(data);
          if (result) {
            finish(result);
            return;
          }
        }
        finish(undefined, new Error(
          '所选 SAFS 终端未返回完整执行结果；sudo/su 后的子 Shell 可能没有 Shell Integration'
        ));
      } catch (error) {
        finish(undefined, error instanceof Error ? error : new Error(String(error)));
      }
    })();
  });
}

async function probeAgentCommandTerminalCwd(
  terminal: vscode.Terminal,
  info: NonNullable<ReturnType<typeof managedRemoteTerminals.get>>,
  forceProbe = false
): Promise<string> {
  // Prefer the live-tracked directory (shell integration / pty cwd tracker) so
  // enabling terminal mode never depends on executing `pwd` while the terminal
  // is busy running another Agent command. Forced probing (e.g. re-clicking the
  // terminal mode button) always asks the terminal itself: a sudo/su 子 Shell
  // has no shell integration, so its live cwd can only be obtained via `pwd`.
  if (!forceProbe) {
    const tracked = reportedRemoteTerminalCwd(terminal, info);
    if (tracked && path.posix.isAbsolute(tracked)) {
      return path.posix.normalize(tracked);
    }
  }
  if (busyAgentCommandTerminals.has(terminal)) {
    throw new Error('所选终端正在执行另一条 Agent 命令');
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  busyAgentCommandTerminals.add(terminal);
  try {
    const result = info.pty
      ? await info.pty.executeForwardedCommand(
          'pwd -P', undefined, controller.signal, 16_384
        )
      : await executeWithTerminalShellIntegration(
          terminal, 'pwd -P', undefined, controller.signal, 16_384
        );
    if (result.exitCode !== 0) throw new Error(`pwd -P 退出码为 ${result.exitCode}`);
    const cwd = result.stdout.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean).at(-1);
    if (!cwd || !path.posix.isAbsolute(cwd)) {
      throw new Error('终端没有返回有效的绝对路径');
    }
    return path.posix.normalize(cwd);
  } finally {
    clearTimeout(timeout);
    busyAgentCommandTerminals.delete(terminal);
  }
}

/** Resolve the terminal's live directory and keep the published workspace /
 *  webview display aligned when the user runs `cd` after enabling terminal mode. */
function liveAgentCommandTerminalCwd(
  terminal: vscode.Terminal,
  info: NonNullable<ReturnType<typeof managedRemoteTerminals.get>>
): string | undefined {
  if (agentCommandTerminal !== terminal) return undefined;
  const live = reportedRemoteTerminalCwd(terminal, info);
  if (!live || !path.posix.isAbsolute(live)) return agentCommandTerminalCwd;
  const normalized = path.posix.normalize(live);
  if (normalized !== agentCommandTerminalCwd) {
    agentCommandTerminalCwd = normalized;
    void refreshAgentCommandTerminalState();
    void publishAgentWorkspace(vscodeContext);
  }
  return agentCommandTerminalCwd;
}

async function executeWithAgentCommandTerminal(
  mountName: string, command: string, remoteCwd: string,
  signal: AbortSignal | undefined, maxOutputBytes: number
): Promise<SshCommandResult | undefined> {
  const terminal = agentCommandTerminal;
  if (!terminal) return undefined;
  const info = managedRemoteTerminals.get(terminal);
  if (!info) {
    agentCommandTerminal = undefined;
    agentCommandTerminalCwd = undefined;
    await refreshAgentCommandTerminalState();
    await publishAgentWorkspace(vscodeContext);
    return undefined;
  }
  if (info.mount.name !== mountName) {
    throw new Error(
      `所选 SAFS 终端属于 ${info.mount.name}，不能执行 ${mountName} 工作区的 Agent 命令`
    );
  }
  if (busyAgentCommandTerminals.has(terminal)) {
    throw new Error('所选 SAFS 终端正在执行另一条 Agent 命令，请稍后重试');
  }
  busyAgentCommandTerminals.add(terminal);
  terminal.show(true);
  bridgeOutput?.appendLine(
    `[Agent 终端转发] $ ${redactSensitiveText(command)} (terminal: ${terminal.name}; cwd: ${remoteCwd})`
  );
  try {
    const result = info.pty
      ? await info.pty.executeForwardedCommand(
          command, undefined, signal, maxOutputBytes
        )
      : await executeWithTerminalShellIntegration(
          terminal, command, remoteCwd, signal, maxOutputBytes
        );
    bridgeOutput?.appendLine(
      `[Agent 终端转发] [${result.exitCode === 0 ? '完成' : `失败: exit ${result.exitCode}`}] ${
        redactSensitiveText(command)
      }`
    );
    return result;
  } finally {
    busyAgentCommandTerminals.delete(terminal);
  }
}

async function executeTerminalOnlyCommand(input: {
  command: string; mountName: string; agentName?: string; source?: 'cli';
}): Promise<Record<string, unknown>> {
  if (!input.command?.trim()) throw new Error('Remote command must not be empty.');
  const terminal = agentCommandTerminal;
  const info = terminal ? managedRemoteTerminals.get(terminal) : undefined;
  if (!terminal || !info) {
    throw new AgentToolError(
      'TERMINAL_TARGET_UNAVAILABLE',
      'No SAFS terminal is selected. Enable Use Current Terminal in Agent Activity.'
    );
  }
  if (info.mount.name !== input.mountName) {
    throw new AgentToolError(
      'TERMINAL_TARGET_MISMATCH',
      `The selected terminal belongs to ${info.mount.name}, not ${input.mountName}.`
    );
  }
  const terminalCwd = liveAgentCommandTerminalCwd(terminal, info);
  if (!terminalCwd) {
    throw new AgentToolError(
      'TERMINAL_TARGET_UNAVAILABLE',
      'No SAFS terminal directory is available. Enable Use Current Terminal in Agent Activity.'
    );
  }
  const responseBudget = Math.max(
    4096,
    Math.min(1024 * 1024, settings().get<number>('agentBackendMaxOutputBytes', 8192))
  );
  const source = input.source ?? 'cli';
  const policy = evaluateBackendCommandPolicy(
    input.command, source, readBackendCommandPolicySettings(settings())
  );
  appendBackendCommandLog({
    source: policy.auditSource,
    agentName: input.agentName,
    mountName: info.mount.name,
    remoteCwd: terminalCwd,
    command: input.command
  }).catch((error) => bridgeOutput?.appendLine(
    `[CLI 命令日志] 写入失败：${error instanceof Error ? error.message : String(error)}`
  ));
  if (!policy.allowed) {
    throw new AgentToolError('POLICY_DENIED',
      `SAFS denied this high-risk command (rule: ${policy.matched}): ${policy.redactedCommand}`,
      { phase: 'preflight', commandExecuted: false, retryable: false }
    );
  }
  const controller = new AbortController();
  const commandTimeoutMs = settings().get<number>('agentBackendTimeoutMs', 0);
  let timedOut = false;
  const timeout = commandTimeoutMs > 0 ? setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, commandTimeoutMs) : undefined;
  try {
    const result = await executeWithAgentCommandTerminal(
      info.mount.name, input.command, terminalCwd, controller.signal, responseBudget
    );
    if (timedOut) throw new Error(`Remote command timed out after ${commandTimeoutMs}ms.`);
    if (!result) throw new Error('The selected SAFS terminal is no longer available.');
    const workspaceRoot = liveAgentCommandTerminalCwd(terminal, info) ?? terminalCwd;
    return { workspaceRoot, ...result };
  } catch (error) {
    if (timedOut) throw new Error(`Remote command timed out after ${commandTimeoutMs}ms.`);
    throw error;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

async function recoverTerminalDiagnostics(context: vscode.ExtensionContext): Promise<void> {
  const directory = path.join(context.globalStorageUri.fsPath, 'terminal-logs');
  let names: string[];
  try {
    names = await readdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      logAsyncFailure('终端诊断恢复失败', error);
    }
    return;
  }
  for (const name of names.filter((candidate) => candidate.endsWith('.stderr.log'))) {
    const file = path.join(directory, name);
    try {
      const cleaned = cleanTerminalDiagnostic(
        redactSensitiveText(decodeTerminalDiagnostic(await readFile(file)))
      );
      if (cleaned.text) {
        bridgeOutput?.appendLine(
          `[终端 stderr] 恢复上次未正常回收的诊断 ${name}${
            cleaned.truncated ? '（仅保留末尾 64 KiB）' : ''
          }\n${cleaned.text}`
        );
      }
      await unlink(file);
    } catch (error) {
      logAsyncFailure(`终端诊断恢复失败 ${name}`, error);
    }
  }
}

async function logManagedTerminalExit(
  terminal: vscode.Terminal,
  info: NonNullable<ReturnType<typeof managedRemoteTerminals.get>>
): Promise<string> {
  const status = terminal.exitStatus;
  const exitLine = `[终端] ${terminal.name} 已关闭；mount=${info.mount.name}；exit=${
    status?.code ?? 'unknown'
  }；reason=${status?.reason ?? 'unknown'}`;
  if (status?.reason === vscode.TerminalExitReason.Process
    && status.code !== 0 && !info.pty?.cleanExit) {
    bridgeOutput?.warn(exitLine);
  } else {
    bridgeOutput?.info(exitLine);
  }
  const diagnostic = info.diagnostic;
  if (!diagnostic) return '';
  let diagnosticText = '';
  try {
    const raw = decodeTerminalDiagnostic(await readFile(diagnostic.file));
    const cleaned = cleanTerminalDiagnostic(redactSensitiveText(raw));
    diagnosticText = cleaned.text;
    if (cleaned.text) {
      bridgeOutput?.appendLine(
        `[终端 stderr] $ ${diagnostic.command}${cleaned.truncated ? '（仅保留末尾 64 KiB）' : ''}\n${
          cleaned.text
        }`
      );
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      bridgeOutput?.appendLine(
        `[终端诊断] 读取 ${diagnostic.file} 失败：${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  } finally {
    await unlink(diagnostic.file).catch((error) => {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        bridgeOutput?.appendLine(
          `[终端诊断] 清理 ${diagnostic.file} 失败：${
            error instanceof Error ? error.message : String(error)
          }`
        );
      }
    });
  }
  return diagnosticText;
}

async function suggestReopeningClosedTerminal(terminal: vscode.Terminal): Promise<void> {
  const reopen = managedRemoteTerminals.get(terminal);
  managedRemoteTerminals.delete(terminal);
  if (!reopen || reopen.cancelled) return;
  const diagnosticText = await logManagedTerminalExit(terminal, reopen);
  const status = terminal.exitStatus;
  const failureText = `${reopen.connectionError ?? ''}\n${diagnosticText}`;
  if (/已取消 SSH (?:认证|密码输入|私钥选择)/.test(failureText)) return;
  if (isSshAuthenticationFailure(failureText)) {
    void notificationWindow.showErrorMessage('SAFS：认证失败，请检查凭据后手动重连。');
    return;
  }
  if (isRemoteDirectoryPermissionDenied(failureText)) {
    handleNotification(notificationWindow.showErrorMessage(
      'SAFS：没有权限访问当前远程目录。', '关闭远程工作区'
    ), () => vscode.commands.executeCommand('workbench.action.closeFolder'), error => logAsyncFailure('关闭工作区失败', error));
    return;
  }
  // 仅当远端连接被异常中断/崩溃时才处理（重连或提示）：
  // - 本地手动在 VS Code 关闭终端（reason=User/Shutdown）不触发；
  // - 启用自动重连后，所有 Process 结束都会恢复；部分 HPC 网关会把空闲超时报告为
  //   exit 0/cleanExit，无法与远端输入 exit 区分；
  // - 未启用自动重连时，exit 0 仅在诊断文本含断线特征时才提示用户。
  const autoReconnect = settings().get<boolean>('terminalAutoReconnect', true);
  if (!shouldRecoverTerminalExit({
    processExit: status?.reason === vscode.TerminalExitReason.Process,
    exitCode: status?.code,
    cleanExit: reopen.pty?.cleanExit ?? false,
    autoReconnect,
    diagnosticText
  })) return;
  // Reconnect into the remote directory currently open in this window
  // (kept in sync by SAFS: 切换远程目录), falling back to the cwd the
  // terminal was originally opened with.
  const location = currentRemoteLocation();
  const remoteCwd = location && location.mountName === reopen.mount.name
    ? location.remotePath
    : reopen.remoteCwd;
  if (autoReconnect) {
    const key = `${reopen.mount.name}\0${remoteCwd}`;
    const lifetimeMs = Math.max(0, Date.now() - reopen.startedAt);
    const fails = nextAutoReconnectAttempt(
      autoReconnectFails.get(key) ?? 0, lifetimeMs, terminalAutoReconnectStableMs
    );
    autoReconnectFails.set(key, fails);
    const transientFailure = isTransientTerminalConnectionFailure(
      failureText, status?.code === undefined && reopen.pty?.cleanExit === false && !reopen.connectionError
    );
    const maxAttempts = transientFailure
      ? maxTransientTerminalAutoReconnectAttempts
      : maxTerminalAutoReconnectAttempts;
    if (fails > maxAttempts) {
      autoReconnectFails.delete(key);
      bridgeOutput?.error(
        `[终端] 已停止自动重连；mount=${reopen.mount.name}；cwd=${remoteCwd}；` +
        `连续失败 ${fails - 1} 次`
      );
      void notificationWindow.showErrorMessage(
        'SAFS：远程终端再次退出，已停止自动重连。'
      );
      return;
    }
    const delayMs = terminalReconnectDelayMs(fails);
    bridgeOutput?.info(
      `[终端] 安排自动重连；mount=${reopen.mount.name}；cwd=${remoteCwd}；` +
      `attempt=${fails}/${Number.isFinite(maxAttempts) ? maxAttempts : '∞'}；delay=${delayMs}ms`
    );
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    await openTerminal(
      vscodeContext, reopen.mount, remoteCwd, undefined, false
    );
    return;
  }
  const selected = await notificationWindow.showInformationMessage(
    'SAFS：远程终端已退出。',
    reconnectRemoteTerminalAction,
    viewSafsLogAction
  );
  if (selected === reconnectRemoteTerminalAction) {
    await openTerminal(vscodeContext, reopen.mount, remoteCwd, undefined, true);
  } else if (selected === viewSafsLogAction) {
    bridgeOutput?.show(true);
  }
}

async function openTerminal(
  context: vscode.ExtensionContext, requestedMount?: MountConfig, requestedRemoteCwd?: string,
  loadedConfig?: BridgeConfig, forceNew = false
): Promise<{ terminal: vscode.Terminal; created: boolean } | undefined> {
  const config = loadedConfig ?? await readConfig();
  const location = requestedMount ? undefined : currentRemoteLocation();
  const mount = requestedMount
    ?? config.mounts.find((candidate) => candidate.name === location?.mountName)
    ?? await selectMount('选择要打开终端的远程连接');
  if (!mount) return undefined;
  const ensureTerminalForwarding = async () => {
    if (context.globalState.get<string[]>(aiForwardMountsKey, []).includes(mount.name)) return;
    try {
      await setAiForwardEnabled(mount, true);
    } catch (error) {
      // The optional local CLI must not prevent opening an SSH shell.
      if (!(error instanceof NodeRuntimeUnavailableError)) throw error;
      bridgeOutput?.appendLine('[终端] 本地 Node.js 不可用，继续打开 SSH 终端，暂不启用 Agent 转发。');
    }
  };
  const folder = await ensureFolder(mount);
  // Use the server-resolved root. Configured roots such as "." are relative
  // to the SSH login directory and cannot be compared directly with the
  // absolute paths stored in remote workspace URIs.
  const remoteRoot = folder.remoteRoot;
  let remoteCwd = requestedRemoteCwd
    ?? (location?.mountName === mount.name ? location.remotePath : folder.defaultRemotePath ?? folder.remoteRoot);
  // 打开终端始终跟随当前打开的远程文件所在目录（无条件，含重开窗口归位）；
  // 仅“切换/打开文件时实时 cd”才由 safs.terminalFollowsActiveFile 控制。
  const fileDirectory = await activeRemoteFileDirectory(mount.name);
  if (fileDirectory) {
    remoteCwd = fileDirectory;
    // openTerminal 已直接把终端放到文件目录，重开归位无需再补检。
    restoredFileSyncPending.delete(mount.name);
  }
  try {
    await ensureRemoteTerminalDirectory(folder, remoteCwd);
  } catch (error) {
    // A terminal cwd may come from history or a terminal-only request and is
    // intentionally independent from the workspace URI/mount path. Report a
    // bad terminal cwd without closing an otherwise valid remote workspace.
    if (isRemoteDirectoryUnavailable(error)) {
      const detail = error instanceof Error ? error.message : String(error);
      bridgeOutput?.appendLine(`[终端] 历史/请求 cwd 不可用：${detail}`);
    }
    throw error;
  }
  const remoteRelative = remoteCwd ? path.posix.relative(remoteRoot, remoteCwd) : '';
  const terminalName = remoteRelative
    ? `SSH: ${mount.name} — ${remoteRelative}`
    : `SSH: ${mount.name}`;
  const terminalId = `${mount.name}\0${remoteRelative}`;
  if (!forceNew) {
    const existingTerminal = vscode.window.terminals.find((terminal) => {
      const options = terminal.creationOptions;
      const identity = 'env' in options ? options.env?.[terminalIdentityEnv] : undefined;
      return identity === terminalId || terminal.name === terminalName;
    });
    if (existingTerminal) {
      existingTerminal.show();
      const existingInfo = managedRemoteTerminals.get(existingTerminal);
      await startTerminalForwarding(
        existingInfo ? () => prepareOpenedTerminalForAgent(existingTerminal, existingInfo) : undefined,
        ensureTerminalForwarding
      );
      return { terminal: existingTerminal, created: false };
    }
  }
  if (openingTerminalIds.has(terminalId)) return undefined;
  openingTerminalIds.add(terminalId);
  try {
    const resolved = resolveMount(config, mount);
    requireConfiguredHostLogin(resolved.hostConfig);
    {
      resolved.hostConfig = await timedPhase(
        `${mount.name} 终端凭据准备`,
        () => resolveStoredHostPassword(context, resolved.hostConfig)
      );
    }
    let terminal!: vscode.Terminal;
    const pty = new SshTerminal(
      resolved.hostConfig, resolved.hostConfig.password, remoteCwd,
      error => {
        bridgeOutput?.error(`[终端] ${mount.name} 连接失败：${error.message}`);
        const entry = managedRemoteTerminals.get(terminal);
        if (entry) { entry.connectionError = error.message; entry.cancelled = isUiCancellation(error); }
      },
      message => bridgeOutput?.appendLine(`[SSH] ${message}`),
      reportedCwd => {
        const entry = managedRemoteTerminals.get(terminal);
        if (entry) { entry.remoteCwd = reportedCwd; queueAgentCommandTerminalRefresh(terminal, reportedCwd); }
      },
      remoteConnectionShortcutHint(platformAdapter.kind) + (
        cliEnabled() && context.globalState.get<boolean>(cliNodeInstallSkippedKey, false)
          ? '；未安装 Node.js，CLI 模式下 Agent 转发能力受限' : ''
      )
    );
    terminal = vscode.window.createTerminal({ name: terminalName, pty, isTransient: true });
    managedRemoteTerminals.set(terminal, { mount, remoteCwd, pty, startedAt: Date.now() });
    terminal.show();
    const openedTerminal = terminal;
    await startTerminalForwarding(
      () => prepareOpenedTerminalForAgent(openedTerminal, managedRemoteTerminals.get(openedTerminal)!),
      ensureTerminalForwarding
    );
    return { terminal, created: true };
  } finally {
    openingTerminalIds.delete(terminalId);
  }
}

// ---- disconnect / status ----

async function disconnect(requested?: MountConfig): Promise<void> {
  const mount = requested ?? await selectMount('选择要断开的 SFTP 连接');
  if (!mount) return;
  const current = currentRemoteLocation();
  if (current?.mountName === mount.name) {
    await vscode.commands.executeCommand('workbench.action.closeFolder');
  }
  registry.delete(mount.name);
  const config = await readConfig();
  const shared = registry.values().some((folder) => folder.hostName === mount.host);
  if (!shared) await pool.disconnect(resolveMount(config, mount).hostConfig.name);
  refreshSafsEntryLabel();

  // Keep the Agent-forwarding preference so reconnecting this mount can
  // restore Agent access through the stable CLI router.
  await backendLifecycle.stop();
  backend = undefined;
  backendBoundMountName = undefined;
  await agentWorkspacePublisher.remove();
}

// ---- Open Config ----

/** 树节点 → 配置定位目标：主机分组取首个账号，历史条目按它所属的主机/挂载。 */
function configFocusForElement(element: TreeElement | undefined): ConfigFocus | undefined {
  if (!element || typeof element !== 'object') return undefined;
  if ('type' in element) {
    if (element.type === 'hostGroup') {
      return { kind: 'host', name: element.ip };
    }
    if (element.type === 'user') return { kind: 'entry', name: element.hostName };
    return { kind: 'entry', name: element.mountName };
  }
  return { kind: 'entry', name: (element as MountConfig).name };
}

/**
 * 命令实参 → 配置定位目标。
 *
 * 各入口传进来的东西不一样：视图条目右键与标题栏聚焦项是树元素（多选时是数组），
 * 错误提示给的是显式定位目标，命令面板可能什么都不给——所以这里必须逐个判形，
 * 不能直接当成 ConfigFocus 用（否则 `focus.name` 会是 undefined）。
 */
async function openConfigForArgument(argument: unknown): Promise<void> {
  const focus = resolveConfigFocus(argument, () => mountsTreeView?.selection[0],
    element => configFocusForElement(element as TreeElement | undefined));
  await openConfig(focus);
}

/** 打开 `~/.safs/config.json`，并按 focus 把光标定位到对应行。 */
async function openConfig(focus?: ConfigFocus): Promise<void> {
  const resolvedPath = await ensureConfigFile(configPath());
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(resolvedPath));
  const editor = await vscode.window.showTextDocument(document);
  if (!focus) return;
  const content = document.getText();
  const offset = focus.kind === 'host' ? hostConfigOffset(content, focus.name) : focus.kind === 'password'
    // 该条目没有 password 字段（私钥/未填）时退回条目本身，别什么都不做。
    ? passwordValueOffset(content, focus.name) ?? configEntryOffset(content, focus.name)
    : configEntryOffset(content, focus.name);
  if (offset === undefined) return;
  const position = document.positionAt(offset);
  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(
    new vscode.Range(position, position),
    vscode.TextEditorRevealType.InCenterIfOutsideViewport
  );
}

// ---- Add Host Account ----

async function input(options: InputOptions): Promise<string | undefined> {
  return vscode.window.showInputBox({
    ...options,
    ignoreFocusOut: true,
    valueSelection: options.value ? [0, options.value.length] : undefined
  }, credentialCancellation.getStore());
}

const required = (label: string) => (value: string): string | undefined =>
  value.trim() ? undefined : `${label}不能为空`;

async function selectAuthentication(title: string): Promise<HostConfig['auth']> {
  const selected = await vscode.window.showQuickPick([
    { label: '密码', description: '连接时输入密码，可选择记住', auth: 'password' as const },
    { label: '密钥', description: '连接时选择本地私钥文件', auth: 'publickey' as const }
  ], { title, placeHolder: '选择 SSH 认证方式', ignoreFocusOut: true });
  return selected?.auth;
}

async function selectPrivateKey(host: HostConfig): Promise<string | undefined> {
  const files = await vscode.window.showOpenDialog({
    title: `选择 SSH 私钥：${host.user}@${host.ip}`, openLabel: '使用此私钥',
    canSelectFiles: true, canSelectFolders: false, canSelectMany: false,
    defaultUri: vscode.Uri.file(path.join(os.homedir(), '.ssh'))
  });
  if (credentialCancellation.getStore()?.isCancellationRequested) throw new vscode.CancellationError();
  return files?.[0]?.fsPath;
}

async function addHostAccount(): Promise<void> {
  const title = 'Add Host Account';
  await ensureConfigFile(configPath());
  const config = await loadConfig(configPath());
  const name = await input({
    title, prompt: '配置名称', value: 'dev', validateInput: required('配置名称')
  });
  if (name === undefined) return;
  const loginText = await input({
    title,
    prompt: 'SSH 登录地址',
    value: `${os.userInfo().username}@10.0.0.1`,
    placeHolder: 'user@10.0.0.1',
    validateInput: value => {
      const login = parseSshLogin(value);
      if (!login) return '请输入 user@IP 或 user@主机名';
      return config.hosts.some(host => host.ip === login.host && host.user === login.user)
        ? '该主机下已存在此账号，请编辑已有账号。' : undefined;
    }
  });
  if (loginText === undefined) return;
  const login = parseSshLogin(loginText);
  if (!login) throw new Error('SSH 登录地址格式无效');
  const auth = await selectAuthentication(title);
  if (!auth) return;

  let vpn = false;
  if (platformAdapter.kind === 'wsl') {
    const selectedVpn = await vscode.window.showQuickPick([
      {
        label: 'No',
        description: 'false（默认）：不使用外部 VPN 中继',
        value: false
      },
      {
        label: 'Yes',
        description: 'true：使用 aTrust 等外部 VPN 时启用中继',
        value: true
      }
    ], {
      title,
      placeHolder: '是否使用外部 VPN（如 aTrust）？',
      ignoreFocusOut: true
    });
    if (!selectedVpn) return;
    vpn = selectedVpn.value;
  }

  const normalizedName = name.trim();
  const existingIndex = config.hosts.findIndex((host) => host.name === normalizedName);
  if (existingIndex >= 0
    && await notificationWindow.showWarningMessage(
      `配置"${normalizedName}"已存在，是否覆盖？`, { modal: true }, '覆盖'
    ) !== '覆盖') return;

  const host: HostConfig = {
    name: normalizedName,
    ip: login.host,
    user: login.user,
    port: 22, auth
  };
  if (platformAdapter.kind === 'wsl') host.vpn = vpn;
  if (existingIndex >= 0) config.hosts[existingIndex] = host;
  else config.hosts.push(host);

  config.mounts = deriveMounts(config.hosts);
  await saveConfig(configPath(), config);
  bridgeOutput?.info(`[配置] 已保存 SFTP 配置 ${normalizedName}`);
  void notificationWindow.showInformationMessage('SAFS：SFTP 配置已保存。');
}

/** 新增一条完整配置；主机节点旁的 + 仍只负责为已有主机追加账号。 */
async function addRemoteDirectoryConfig(): Promise<void> {
  await ensureConfigFile(configPath());
  const config = await loadConfig(configPath());
  const details = await promptNewHost(config.hosts, () => os.userInfo().username, input, selectAuthentication);
  if (!details) return;
  const { name, ip, portText, user, auth } = details;

  const normalizedName = name.trim();
  const normalizedIp = ip.trim();
  const normalizedUser = user.trim();
  const existing = config.hosts.find((host) => host.ip === normalizedIp);
  if (existing) throw new Error('该主机 IP 已存在，请在已有主机节点下添加账号。');
  const aliases = { ...(config.host_aliases ?? {}) };
  if (normalizedName === normalizedIp) delete aliases[normalizedIp];
  else aliases[normalizedIp] = normalizedName;
  if (Object.keys(aliases).length > 0) config.host_aliases = aliases;
  else delete config.host_aliases;
  const host: HostConfig = {
    name: normalizedIp, ip: normalizedIp, port: Number(portText.trim()), user: normalizedUser, auth
  };
  host.name = mountNameFor(host, config.host_aliases);
  config.hosts.push(host);
  config.mounts = deriveMounts(config.hosts);
  await saveConfig(configPath(), config);
  // 同步内存里的当前配置：别名解析要据此让真实存在的名字优先。
  lastReadConfig = config;
  bridgeOutput?.info(`[配置] 已保存主机 ${normalizedName} 的账号 ${normalizedUser}`);
  void notificationWindow.showInformationMessage(
    `SAFS：配置"${host.name}"已保存。`
  );
}

async function addHostCredentials(
  context: vscode.ExtensionContext, requested: HostConfig | HostGroupItem
): Promise<void> {
  const config = await loadConfig(configPath());
  const requestedGroup = 'type' in requested && requested.type === 'hostGroup'
    ? requested
    : undefined;
  const requestedHost = 'type' in requested ? undefined : requested;
  const groupHosts = requestedGroup
    ? config.hosts.filter((host) => host.ip === requestedGroup.ip)
    : [];
  // 主机节点的 ＋ 只追加账号：只有"还没填账号"的那条会被复用，其余一律新增，
  // 不再出现"单账号主机被下一个账号覆盖"的情况。指定主机名时按名字定位。
  let index = accountTargetIndex(config, requestedGroup
    ? { ip: requestedGroup.ip }
    : { name: requestedHost?.name });
  if (index < 0 && requestedHost) throw new Error(`SSH 主机不存在：${requestedHost.name}`);
  const host = index >= 0 ? config.hosts[index] : groupHosts[0];
  if (!host) {
    throw new Error(`IP 为 ${requestedGroup?.ip ?? requestedHost?.ip} 的 SSH 主机不存在`);
  }
  const hostDisplayName = hierarchicalHostName(host, config.host_aliases);
  const title = hostDisplayName === host.name || hostDisplayName === host.ip
    ? `配置主机：${host.name}`
    : `配置主机：${host.name}（${hostDisplayName}）`;
  const user = await input({
    title,
    prompt: '账号',
    // 追加新账号时默认用本机账号名，改已有那条时才预填它的账号。
    value: (index >= 0 ? host.user : '') || os.userInfo().username,
    validateInput: value => required('账号')(value)
      ?? (config.hosts.some((candidate, candidateIndex) => candidateIndex !== index
        && candidate.ip === host.ip && candidate.user === value.trim())
        ? '该主机下已存在此账号，请编辑已有账号或使用其他账号。' : undefined)
  });
  if (user === undefined) return;
  const auth = await selectAuthentication(title);
  if (!auth) return;

  const normalizedUser = user.trim();
  // Adding a duplicate account must never overwrite an existing login.
  const matchingUserIndex = config.hosts.findIndex((candidate) =>
    candidate.ip === host.ip && candidate.user === normalizedUser
  );
  if (matchingUserIndex >= 0 && matchingUserIndex !== index) {
    throw new Error(`主机 ${host.ip} 下已存在账号 '${normalizedUser}'，请编辑已有账号。`);
  }
  const targetHost = index >= 0 ? config.hosts[index] : host;
  // 配置名是 `主机名(账号)`：主机名取配置的别名（支持中文），没配时退回 IP。
  const generatedName = mountNameFor({ ...host, user: normalizedUser }, config.host_aliases);
  const nameConflict = config.hosts.findIndex((candidate, candidateIndex) =>
    candidate.name === generatedName && candidateIndex !== index
  );
  if (nameConflict >= 0) {
    throw new Error(`配置名"${generatedName}"已存在，请使用其他主机名或账号。`);
  }
  const updated: HostConfig = {
    ...targetHost,
    name: generatedName,
    user: normalizedUser, auth
  };
  delete updated.password;
  delete updated.private_key_path;
  if (index >= 0) {
    await context.secrets.delete(hostPasswordKey(updated));
    sessionPasswords.delete(hostPasswordKey(updated));
  }
  const previousName = index >= 0 ? config.hosts[index]?.name : undefined;
  if (index < 0) {
    index = config.hosts.length;
    config.hosts.push(updated);
  } else {
    config.hosts[index] = updated;
  }
  config.mounts = deriveMounts(config.hosts);
  await saveConfig(configPath(), config);
  // 同步内存里的当前配置：别名解析要据此让真实存在的名字优先。
  lastReadConfig = config;
  if (previousName && previousName !== updated.name) {
    // 这条记录改了名（例如刚补上账号的占位主机）：旧名字的窗口/历史/同步都要跟着搬。
    const renamed = new Map([[previousName, updated.name]]);
    await rememberMountRenames(renamed);
    await applyMountRenames(renamed);
    void refreshRemoteWorkspaceNames().catch(
      (error) => logAsyncFailure('刷新远程工作区名称失败', error)
    );
  }
  bridgeOutput?.info(`[配置] 已保存主机登录配置 ${updated.name}（账号 ${updated.user}）`);
  void notificationWindow.showInformationMessage(`SAFS：主机"${updated.name}"的登录配置已保存。`);
}

function requireConfiguredHostLogin(host: HostConfig): void {
  if (!host.user.trim()) {
    // 带上主机名：错误提示里的「打开配置」会定位到这条记录（没有 password 字段时退回条目行）。
    throw new ConfigActionRequiredError(
      `主机"${host.name}"尚未配置账号，请在新视图中点击主机旁的 +。`,
      [addHostAccountAction, openConfigAction],
      host.name
    );
  }
}

// ---- CLI / Remote Ops ----

async function mountAndFolder(mountName: string): Promise<{
  mount: MountConfig;
  folder: RemoteFolder;
}> {
  const config = await readConfig();
  const mount = config.mounts.find((candidate) => candidate.name === mountName);
  if (!mount) throw new Error(`Remote mount does not exist: ${mountName}`);
  const folder = await ensureFolder(mount);
  const background = backgroundAgentScope.getStore();
  if (background && (!forwardsOnActivation() || background.mountName !== mountName
    || background.endpointKey !== folder.endpointKey)) {
    throw new AgentToolError('REMOTE_WORKSPACE_NOT_FOUND', 'The account configuration changed. List workspaces again.');
  }
  return { mount, folder };
}

function windowBoundMountName(boundMountName: string, requested?: string): string {
  if (requested && requested !== boundMountName) {
    throw new Error(
      `This CLI backend is bound to mount "${boundMountName}" and cannot access "${requested}".`
    );
  }
  return boundMountName;
}

function forwardedWindowMountName(
  context: vscode.ExtensionContext, boundMountName: string, requested?: string
): string {
  const enabled = new Set(context.globalState.get<string[]>(aiForwardMountsKey, []));
  if (backgroundAgentScope.getStore()?.mountName !== boundMountName && !enabled.has(boundMountName)) {
    throw new Error(`Agent forwarding is not enabled: ${boundMountName}`);
  }
  return windowBoundMountName(boundMountName, requested);
}

function agentWorkspaceBoundaryError(message: string): AgentToolError {
  return new AgentToolError('WORKSPACE_BOUNDARY_VIOLATION', message, {
    nonRetryable: true,
    mustStopNow: true,
    prohibitedFallback: 'safs exec',
    action: 'Report the boundary rejection to the user. Do not retry the file operation through safs exec.'
  });
}

/** Resolve a write destination through existing symlinks, allowing a missing leaf. */
async function realpathForRemoteWrite(session: SftpSession, remotePath: string): Promise<string> {
  let candidate = path.posix.normalize(remotePath);
  const suffix: string[] = [];
  while (true) {
    try {
      const resolved = await session.realpath(candidate);
      return path.posix.join(resolved, ...suffix.reverse());
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && Number(code) !== 2) throw error;
      try {
        const stat = await session.stat(candidate);
        if (stat.type === 'symbolic-link') {
          throw agentWorkspaceBoundaryError(`Cannot safely resolve symbolic link in write target: ${remotePath}`);
        }
        throw agentWorkspaceBoundaryError(`Cannot safely resolve existing write target: ${remotePath}`);
      } catch (statError) {
        if (statError instanceof AgentToolError) throw statError;
        const statCode = (statError as NodeJS.ErrnoException).code;
        if (statCode !== 'ENOENT' && Number(statCode) !== 2) throw statError;
      }
      const parent = path.posix.dirname(candidate);
      if (parent === candidate) throw error;
      suffix.push(path.posix.basename(candidate));
      candidate = parent;
    }
  }
}

/** Resolve an Agent file-transfer path without allowing it to leave this window's workspace. */
function transferRemotePath(folder: RemoteFolder, value: string): string {
  const workspaceRoot = currentWorkspacePath(folder);
  const resolved = value.startsWith('/')
    ? path.posix.normalize(value)
    : path.posix.resolve(workspaceRoot, value);
  if (!isRemotePathInsideRoot(workspaceRoot, resolved)) {
    throw agentWorkspaceBoundaryError(`Transfer path is outside workspaceRoot: ${value}`);
  }
  return resolved;
}

function isMissingRemoteError(error: unknown): boolean {
  const code = (error as { code?: unknown }).code;
  return code === 2 || code === 'ENOENT';
}

async function ensureRemoteTransferDirectory(
  session: SftpSession, realWorkspaceRoot: string, remoteDir: string
): Promise<string> {
  if (!isRemotePathInsideRoot(realWorkspaceRoot, remoteDir)) {
    throw agentWorkspaceBoundaryError(`Upload directory is outside workspaceRoot: ${remoteDir}`);
  }
  const relative = path.posix.relative(realWorkspaceRoot, remoteDir);
  let current = realWorkspaceRoot;
  for (const part of relative.split('/').filter(Boolean)) {
    const candidate = path.posix.join(current, part);
    let stat;
    try {
      stat = await session.stat(candidate);
    } catch (error) {
      if (!isMissingRemoteError(error)) throw error;
      try {
        await session.createDirectory(candidate);
      } catch (mkdirError) {
        // Concurrent uploads or creates can win the mkdir race.
        stat = await session.stat(candidate).catch(() => { throw mkdirError; });
      }
      stat ??= await session.stat(candidate);
    }
    if (stat.type === 'symbolic-link') {
      throw new Error(`Upload directory contains a symbolic link: ${candidate}`);
    }
    if (stat.type !== 'directory') {
      throw new Error(`Upload directory component is not a directory: ${candidate}`);
    }
    current = await session.realpath(candidate);
    if (!isRemotePathInsideRoot(realWorkspaceRoot, current)) {
      throw agentWorkspaceBoundaryError(`Upload directory escapes workspaceRoot through a symbolic link: ${candidate}`);
    }
  }
  return current;
}

async function verifyRemoteTransferFileDestination(
  session: SftpSession, realWorkspaceRoot: string, remotePath: string
): Promise<void> {
  const realParent = await session.realpath(path.posix.dirname(remotePath));
  if (!isRemotePathInsideRoot(realWorkspaceRoot, realParent)) {
    throw agentWorkspaceBoundaryError(`Upload parent directory is outside workspaceRoot: ${remotePath}`);
  }
  try {
    const stat = await session.stat(remotePath);
    if (stat.type === 'symbolic-link') {
      throw new Error(`Upload target is a symbolic link and cannot be replaced: ${remotePath}`);
    }
    if (stat.type === 'directory') {
      throw new Error(`Upload target is a directory and cannot be replaced: ${remotePath}`);
    }
    const realPath = await session.realpath(remotePath);
    if (!isRemotePathInsideRoot(realWorkspaceRoot, realPath)) {
      throw agentWorkspaceBoundaryError(`Upload target is outside workspaceRoot: ${remotePath}`);
    }
  } catch (error) {
    if (!isMissingRemoteError(error)) throw error;
  }
}

function localPlaceholderPath(folder: RemoteFolder, remotePath: string): string {
  return vscode.Uri.from({ scheme: 'file', path: placeholderPathForRemote(folder, remotePath) }).fsPath;
}

async function localTransferRoot(folder: RemoteFolder): Promise<string> {
  return ensureAgentCwdSubdirectory(
    localRootForFolder(folder), folder.remoteRoot, currentWorkspacePath(folder)
  );
}

/** The remote directory currently open in this window, or the login home. */
function currentWorkspacePath(folder: RemoteFolder): string {
  const background = backgroundAgentScope.getStore();
  if (background?.mountName === folder.mountName) return background.remotePath;
  const location = currentRemoteLocation();
  if (location && location.mountName === folder.mountName) {
    return location.remotePath;
  }
  return folder.defaultRemotePath ?? folder.remoteRoot;
}

/**
 * 解析远程路径：相对路径基于当前 VS Code 工作区目录，而不是配置的挂载根。
 * 绝对路径仍可访问挂载外的位置，用于只读工具（list/search）查看
 * ~/.bashrc、/etc/hosts 等明确指定的路径。
 */
function resolveRemotePath(folder: RemoteFolder, value = '.'): string {
  return value.startsWith('/')
    ? path.posix.normalize(value)
    : path.posix.resolve(currentWorkspacePath(folder), value);
}

async function remoteList(input: {
  mountName: string; path?: string; limit?: number; cursor?: string;
}): Promise<unknown> {
  const { folder } = await mountAndFolder(input.mountName);
  const remotePath = resolveRemotePath(folder, input.path);
  const entries = await (await pool.get(folder.hostName)).readDirectory(remotePath);
  return { path: remotePath, ...pageDirectory(entries, remotePath, input) };
}

const maxCliTextBytes = 5 * 1024 * 1024;

async function runSnapshotCommand(context: vscode.ExtensionContext, mountName: string, root: string, command: string) {
  const { mount } = await mountAndFolder(mountName);
  const resolved = resolveMount(await readConfig(), mount);
  requireConfiguredHostLogin(resolved.hostConfig);
  const host = await resolveStoredHostPassword(context, resolved.hostConfig);
  const result = await executeSshCommand(host, host.password, root, command,
    AbortSignal.timeout(120_000), 1024 * 1024, '__SAFS_SNAPSHOT_' + randomBytes(16).toString('hex') + '__');
  if (result.exitCode !== 0 || result.truncated) throw new Error(result.stderr || 'SAFS snapshot command failed');
  return result;
}

async function captureCliSnapshot(context: vscode.ExtensionContext | undefined, mountName: string,
  folder: RemoteFolder, operation: string, targets: string[]): Promise<{ snapshotId?: string }> {
  if (!context) return {};
  const root = currentWorkspacePath(folder);
  const session = await pool.get(folder.hostName);
  if (await session.realpath(root) !== root) throw new Error('Snapshot workspace root must be a canonical path');
  const snapshotId = await saveRemoteSnapshot(
    command => runSnapshotCommand(context, mountName, root, command), root, operation, targets,
    false, ids => agentActivityStore.expireSnapshots(ids)
  );
  return { snapshotId };
}

async function remoteRead(input: RemoteReadOptions & { mountName: string }): Promise<unknown> {
  const { folder, mount } = await mountAndFolder(input.mountName);
  const requestedPath = resolveRemotePath(folder, input.path);
  const session = await pool.get(folder.hostName);
  const resolved = await session.statResolved(requestedPath);
  if (resolved.stat.type !== 'file') {
    throw new Error(`remote_read requires a regular file: ${input.path}`);
  }
  const result = await readTextWithLineLookup(resolved.stat.size,
    (offset, length) => session.readFileRange(resolved.path, offset, length),
    { ...input, path: resolved.path }, async command => {
      const configured = resolveMount(await readConfig(), mount);
      requireConfiguredHostLogin(configured.hostConfig);
      const host = await resolveStoredHostPassword(vscodeContext, configured.hostConfig);
      const timeoutMs = settings().get<number>('agentBackendTimeoutMs', 0);
      return executeSshCommand(host, host.password, currentWorkspacePath(folder), command,
        timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined, 128 * 1024,
        '__SAFS_LINE_READ_' + randomBytes(16).toString('hex') + '__');
    });
  const key = folderUri(folder, requestedPath);
  if (result.offset === 0 && !result.truncated && !saveConfirmation.attempts.get(key)?.busy) {
    saveConfirmation.discard(key);
  }
  return { path: resolved.path, ...result };

}

async function downloadMutationBackup(
  context: vscode.ExtensionContext, session: SftpSession, remotePath: string,
  remote: Awaited<ReturnType<SftpSession['stat']>>, timeoutMs?: number
): Promise<{ localBackupPath: string }> {
  const storage = context.globalStorageUri.fsPath;
  void pruneLocalMutationBackups(storage).catch(error => logAsyncFailure('清理过期本地备份失败', error));
  const parent = localMutationBackupRoot(storage);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const root = await mkdtemp(path.join(parent, 'backup-'));
  const localBackupPath = path.join(root, 'original');
  try {
    const completed = remote.type === 'directory'
      ? await downloadRemoteDirectory(session, remotePath, localBackupPath, timeoutMs, root, true, true)
      : await transferRemoteFileToLocal(session, remotePath, {
        size: remote.size, mtimeMs: remote.mtime, permissions: 0o600
      }, localBackupPath, timeoutMs, true);
    if (!completed) throw new Error('Local backup was cancelled. The remote operation did not start.');
    const current = await session.stat(remotePath);
    if (current.type !== remote.type || current.size !== remote.size || current.mtime !== remote.mtime) {
      throw new Error('Remote path changed during backup. The remote operation did not start.');
    }
    if (remote.type === 'file' && (await stat(localBackupPath)).size !== remote.size) {
      throw new Error('Local backup is incomplete. The remote operation did not start.');
    }
    const completedAt = new Date();
    await utimes(root, completedAt, completedAt);
    return { localBackupPath };
  } catch (error) {
    await rm(root, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

async function remoteWrite(input: {
  mountName: string; path: string; content: string; allowEmpty?: boolean; append?: boolean;
}, context?: vscode.ExtensionContext): Promise<unknown> {
  const { folder } = await mountAndFolder(input.mountName);
  const workspaceRoot = currentWorkspacePath(folder);
  const remotePath = input.path.startsWith('/')
    ? path.posix.normalize(input.path)
    : path.posix.resolve(workspaceRoot, input.path);
  if (!isRemotePathInsideRoot(workspaceRoot, remotePath)) {
    throw agentWorkspaceBoundaryError(`Write path is outside workspaceRoot: ${input.path}`);
  }
  const uri = vscode.Uri.parse(folderUri(folder, remotePath));
  const content = new TextEncoder().encode(input.content);
  let existing: Awaited<ReturnType<SftpSession['stat']>> | undefined;
  let targetExists = false;
  if (context) {
    if (input.allowEmpty !== undefined && typeof input.allowEmpty !== 'boolean') throw new Error('allowEmpty must be a boolean');
    if (input.allowEmpty !== true && !input.content.trim()) throw new Error('Empty replacement requires --allow-empty');
    const session = await pool.get(folder.hostName);
    await verifiedRemoteDestination(folder, session, input.path);
    existing = await session.stat(remotePath).catch((error: unknown) => {
      if (!isMissingRemoteError(error)) throw error;
      return undefined;
    });
    if (existing && existing.type !== 'file') throw new Error('SAFS write requires a regular file');
    targetExists = existing !== undefined;
  }
  const snapshot = context ? await captureMutationBackup(
    settings().get<boolean>('snapshots.enabled', true), !!existing && existing.size > maxCliTextBytes,
    () => captureCliSnapshot(context, input.mountName, folder, 'remote_write', [remotePath]),
    async () => downloadMutationBackup(context, await pool.get(folder.hostName), remotePath, existing!,
      settings().get<number>('agentBackendTimeoutMs', 0))
  ) : {};
  if (context && input.append === true) {
    await provider.appendFile(uri, content, workspaceRoot, targetExists);
    return { path: remotePath, ...snapshot, written: true, bytes: content.length, append: true };
  }
  const saved = await provider.saveFile(uri, content, { create: true, overwrite: true }, false,
    workspaceRoot, undefined, context ? 'overwrite' : 'reject');
  return { path: remotePath, ...snapshot, ...(saved.remotePreferred
    ? adoptedRemoteSaveResult(saved.remoteContent!, saved.permissions, !context)
    : { written: true, bytes: saved.bytes }) };
}

async function remoteCreate(input: {
  mountName: string; path: string; type: 'file' | 'directory';
}): Promise<unknown> {
  const { folder } = await mountAndFolder(input.mountName);
  const workspaceRoot = currentWorkspacePath(folder);
  const remotePath = transferRemotePath(folder, input.path);
  if (remotePath === workspaceRoot) {
    throw new Error(`The workspace root itself cannot be created: ${input.path}`);
  }
  if (!['file', 'directory'].includes(input.type)) throw new Error('Create type must be file or directory.');
  const session = await pool.get(folder.hostName);
  const directory = input.type === 'directory' ? remotePath : path.posix.dirname(remotePath);
  await ensureRemoteTransferDirectory(session, workspaceRoot, directory);
  if (input.type === 'directory') {
    return { path: remotePath, type: 'directory' };
  }
  try {
    await session.stat(remotePath);
    throw new Error(`The remote path already exists: ${input.path}`);
  } catch (error) {
    if (!isMissingRemoteError(error)) throw error;
  }
  await session.writeFile(remotePath, new Uint8Array(), { create: true, overwrite: false });
  return { path: remotePath, type: 'file', bytes: 0 };
}

async function remoteEdit(input: {
  mountName: string; path: string; edits: RemoteTextEdit[];
}, context?: vscode.ExtensionContext): Promise<unknown> {
  const { folder } = await mountAndFolder(input.mountName);
  const session = await pool.get(folder.hostName);
  const entry = await verifiedRemoteEntry(folder, session, input.path);
  if (entry.stat.type !== 'file') {
    throw new Error(`remote_edit requires a regular file: ${input.path}`);
  }
  // Text edits hold both the source and result in memory.
  const editLimit = context ? 64 * 1024 * 1024 : maxRemoteEditFileBytes;
  if (entry.stat.size > editLimit) {
    throw new Error(`remote_edit source exceeds ${editLimit} bytes: ${input.path}`);
  }
  const data = await session.readFile(entry.remotePath);
  const expectedVersion = context ? undefined : await session.stat(entry.remotePath);
  if (expectedVersion && (expectedVersion.type !== 'file' || expectedVersion.size !== data.byteLength
    || expectedVersion.size !== entry.stat.size || expectedVersion.mtime !== entry.stat.mtime)) {
    throw new Error(`remote_edit source changed while it was being read: ${input.path}`);
  }
  if (data.length > editLimit) {
    throw new Error(`remote_edit source exceeds ${editLimit} bytes: ${input.path}`);
  }
  let content: string;
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    throw new Error(`remote_edit requires valid UTF-8 text: ${input.path}`);
  }
  const edited = applyRemoteTextEdits(content, input.edits);
  const encoded = new TextEncoder().encode(edited.content);
  if (encoded.length > editLimit) {
    throw new Error(`remote_edit result exceeds ${editLimit} bytes: ${input.path}`);
  }
  const uri = vscode.Uri.parse(folderUri(folder, entry.remotePath));
  const snapshot = context ? await captureMutationBackup(
    settings().get<boolean>('snapshots.enabled', true), entry.stat.size > maxCliTextBytes,
    () => captureCliSnapshot(context, input.mountName, folder, 'remote_edit', [entry.remotePath]),
    () => downloadMutationBackup(context, session, entry.remotePath, entry.stat,
      settings().get<number>('agentBackendTimeoutMs', 0))
  ) : {};
  const saved = await provider.saveFile(uri, encoded, { create: false, overwrite: true }, false,
    currentWorkspacePath(folder), expectedVersion, context ? 'overwrite' : 'reject');
  if (saved.remotePreferred) return { path: entry.remotePath, replacements: 0, ...snapshot, ...adoptedRemoteSaveResult(saved.remoteContent!, saved.permissions, !context) };
  return {
    path: entry.remotePath,
    replacements: edited.replacements,
    bytes: encoded.length,
    ...snapshot
  };
}

async function verifiedRemoteEntry(
  folder: RemoteFolder, session: SftpSession, value: string,
  options: { allowWorkspaceRoot?: boolean; allowSymbolicLink?: boolean } = {}
) {
  const workspaceRoot = currentWorkspacePath(folder);
  const remotePath = transferRemotePath(folder, value);
  if (!options.allowWorkspaceRoot && remotePath === workspaceRoot) {
    throw new Error(`The workspace root itself cannot be modified: ${value}`);
  }
  const realParent = await session.realpath(path.posix.dirname(remotePath));
  if (!isRemotePathInsideRoot(workspaceRoot, realParent)) {
    throw agentWorkspaceBoundaryError(`Target parent escapes workspaceRoot through a symbolic link: ${value}`);
  }
  const stat = await session.stat(remotePath);
  if (stat.type === 'symbolic-link') {
    if (!options.allowSymbolicLink) {
      throw new Error(`This operation does not accept a symbolic link: ${value}`);
    }
  } else {
    const realPath = await session.realpath(remotePath);
    if (!isRemotePathInsideRoot(workspaceRoot, realPath)) {
      throw agentWorkspaceBoundaryError(`Target escapes workspaceRoot through a symbolic link: ${value}`);
    }
  }
  return { remotePath, stat };
}

async function verifiedRemoteDestination(
  folder: RemoteFolder, session: SftpSession, value: string, allowWorkspaceDirectory = false
): Promise<{ path: string; exists: boolean; isDirectory: boolean }> {
  const workspaceRoot = currentWorkspacePath(folder);
  const remotePath = transferRemotePath(folder, value);
  if (remotePath === workspaceRoot) {
    if (allowWorkspaceDirectory) {
      const resolved = await session.statResolved(remotePath);
      if (resolved.path !== workspaceRoot || resolved.stat.type !== 'directory') {
        throw agentWorkspaceBoundaryError(`Invalid destination workspace root: ${value}`);
      }
      return { path: remotePath, exists: true, isDirectory: true };
    }
    throw new Error(`The workspace root itself cannot be replaced: ${value}`);
  }
  const realParent = await session.realpath(path.posix.dirname(remotePath));
  if (!isRemotePathInsideRoot(workspaceRoot, realParent)) {
    throw agentWorkspaceBoundaryError(`Target parent escapes workspaceRoot through a symbolic link: ${value}`);
  }
  const stat = await session.stat(remotePath).catch((error: unknown) => {
    if (!isMissingRemoteError(error)) throw error;
    return undefined;
  });
  if (stat && stat.type !== 'symbolic-link') {
    const realPath = await session.realpath(remotePath);
    if (!isRemotePathInsideRoot(workspaceRoot, realPath)) {
      throw agentWorkspaceBoundaryError(`Existing target escapes workspaceRoot through a symbolic link: ${value}`);
    }
  }
  return { path: remotePath, exists: stat !== undefined, isDirectory: stat?.type === 'directory' };
}

async function remoteDelete(input: {
  mountName: string; path: string; recursive?: boolean; force?: boolean;
}, context?: vscode.ExtensionContext): Promise<unknown> {
  const timeoutMs = settings().get<number>('agentBackendTimeoutMs', 0);
  const deadline = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
  const startedAt = Date.now();
  const { folder } = await mountAndFolder(input.mountName);
  const session = await pool.get(folder.hostName);
  const entry = await verifiedRemoteEntry(folder, session, input.path, {
    allowSymbolicLink: true
  });
  const recursive = input.recursive === true;
  const uri = vscode.Uri.parse(folderUri(folder, entry.remotePath));
  let backup: { snapshotId?: string; localBackupPath?: string } = {};
  if (context) {
    if (entry.stat.type === 'directory' && !recursive
      && (await session.readDirectory(entry.remotePath, deadline)).length > 0) {
      throw new Error('Directory is not empty. Use safs delete --recursive to delete it.');
    }
    backup = await captureMutationBackup(
      settings().get<boolean>('snapshots.enabled', true) && !input.force,
      () => exceedsDeleteSnapshotLimit(session, entry.remotePath, entry.stat, recursive, deadline),
      () => captureCliSnapshot(context, input.mountName, folder, 'remote_delete', [entry.remotePath]),
      async () => {
        deadline?.throwIfAborted();
        const remaining = deadline ? Math.max(1, timeoutMs - (Date.now() - startedAt)) : undefined;
        return downloadMutationBackup(context, session, entry.remotePath, entry.stat, remaining);
      }
    );
    deadline?.throwIfAborted();
  }
  await provider.delete(uri, { recursive });
  return { ...backup, path: entry.remotePath, type: entry.stat.type, recursive };
}

async function remoteChmod(input: {
  mountName: string; path: string; mode: string;
}): Promise<unknown> {
  const { folder } = await mountAndFolder(input.mountName);
  const session = await pool.get(folder.hostName);
  const entry = await verifiedRemoteEntry(folder, session, input.path);
  const mode = Number.parseInt(input.mode, 8);
  await session.chmod(entry.remotePath, mode);
  return { path: entry.remotePath, mode: input.mode };
}

async function remoteMove(input: {
  mountName: string; sourcePath: string; targetPath: string;
}): Promise<unknown> {
  const { folder } = await mountAndFolder(input.mountName);
  const session = await pool.get(folder.hostName);
  const source = await verifiedRemoteEntry(folder, session, input.sourcePath, {
    allowSymbolicLink: true
  });
  const destination = await verifiedRemoteDestination(folder, session, input.targetPath, true);
  if (source.remotePath === destination.path) throw new Error('Source and target must be different paths.');
  const target = destination.isDirectory
    ? await verifiedRemoteDestination(
      folder, session, path.posix.join(destination.path, path.posix.basename(source.remotePath))
    )
    : destination;
  const targetPath = target.path;
  if (source.remotePath === targetPath) throw new Error('Source and target must be different paths.');
  if (target.exists) throw new Error(`Destination already exists: ${targetPath}`);
  await provider.rename(
    vscode.Uri.parse(folderUri(folder, source.remotePath)),
    vscode.Uri.parse(folderUri(folder, targetPath)),
    { overwrite: false }
  );
  return { sourcePath: source.remotePath, targetPath };
}

async function executeRemoteCommand(
  context: vscode.ExtensionContext,
  input: {
    command: string; mountName: string; remoteCwd?: string; source?: string; agentName?: string;
    captureForBackend?: boolean;
  },
  token?: vscode.CancellationToken
): Promise<Record<string, unknown>> {
  if (!input.command?.trim()) throw new Error('Remote command must not be empty.');
  const { mount, folder } = await mountAndFolder(input.mountName);
  // SCM binds each command to its own workspace folder, including multi-root windows.
  const workspaceRoot = input.source === 'remote_git' && input.remoteCwd
    ? input.remoteCwd : currentWorkspacePath(folder);
  const requestedCwd = input.remoteCwd?.startsWith('/')
    ? path.posix.normalize(input.remoteCwd)
    : path.posix.resolve(workspaceRoot, input.remoteCwd ?? '.');
  if (!isRemotePathInsideRoot(workspaceRoot, requestedCwd)) {
    throw agentWorkspaceBoundaryError(`remoteCwd is outside workspaceRoot: ${input.remoteCwd}`);
  }
  const session = await pool.get(mount.host);
  const resolveDirectory = async (target: string, operation: 'workspace-root' | 'working-directory') => {
    const safePath = redactSensitiveText(target);
    const details = { phase: 'preflight', commandExecuted: false, operation, path: safePath };
    try {
      const resolved = await session.statResolved(target);
      if (resolved.stat.type === 'directory') return resolved.path;
    } catch (error) {
      const code = String((error as NodeJS.ErrnoException).code);
      if (code === 'ENOENT' || code === '2') {
        const cwd = operation === 'working-directory';
        throw new AgentToolError(cwd ? 'WORKING_DIRECTORY_NOT_FOUND' : 'PATH_NOT_FOUND',
          `Remote directory does not exist: ${safePath}`, {
            ...details, retryable: cwd,
            hint: cwd ? 'Verify the path. If an earlier step creates it, run that step separately and retry the remaining command.'
              : 'Check that the original workspace directory still exists.'
          });
      }
      if (['EACCES', 'EPERM', '3'].includes(code)) {
        throw new AgentToolError('PERMISSION_DENIED', `Cannot access remote directory: ${safePath}`,
          { ...details, retryable: false, hint: 'Check remote directory access permissions.' });
      }
      throw error;
    }
    throw new AgentToolError('PATH_TYPE', `Remote path is not a directory: ${safePath}`,
      { ...details, retryable: false, hint: 'Check the directory argument and list its parent.' });
  };
  const realWorkspaceRoot = await resolveDirectory(workspaceRoot, 'workspace-root');
  const remoteCwd = requestedCwd === workspaceRoot ? realWorkspaceRoot
    : await resolveDirectory(requestedCwd, 'working-directory');
  if (!isRemotePathInsideRoot(realWorkspaceRoot, remoteCwd)) {
    throw agentWorkspaceBoundaryError(`remoteCwd escapes workspaceRoot through a symbolic link: ${requestedCwd}`);
  }
  // 命令输出上限：Agent 上下文 token 保护。超限截断并标记 truncated: true，
  // 避免单次 head/cat/grep 把几十万 token 灌进会话。
  const responseBudget = Math.max(
    4096,
    Math.min(1024 * 1024, settings().get<number>('agentBackendMaxOutputBytes', 8192))
  );
  const source = input.source ?? 'cli';
  const retainOutput = input.captureForBackend === true;
  const maxOutputBytes = retainOutput ? 16 * 1024 * 1024 : responseBudget;
  const logFailure = (error: unknown): void => {
    bridgeOutput?.appendLine(
      `[CLI 命令日志] 写入失败：${error instanceof Error ? error.message : String(error)}`
    );
  };
  const policy = evaluateBackendCommandPolicy(
    input.command, source, readBackendCommandPolicySettings(settings())
  );
  appendBackendCommandLog({
    source: policy.auditSource,
    agentName: input.agentName,
    mountName: mount.name,
    remoteCwd,
    command: input.command
  }).catch(logFailure);
  const boundaryViolation = remoteCommandBoundaryViolation(
    input.command, workspaceRoot, requestedCwd
  );
  if (boundaryViolation) {
    const target = redactSensitiveText(boundaryViolation.target);
    bridgeOutput?.appendLine(
      `[工作区边界拦截] 拒绝远程命令：${policy.redactedCommand}（目标：${target}）`
    );
    throw agentWorkspaceBoundaryError(
      boundaryViolation.kind === 'working-directory'
        ? `The command cannot change its working directory outside workspaceRoot: ${target}`
        : `The command cannot write outside workspaceRoot: ${target}. Use a structured SAFS file operation and do not bypass it with exec.`
    );
  }
  const workingDirectories = new Set<string>();
  remoteCommandWriteTargets(input.command, requestedCwd, workingDirectories);
  for (const target of workingDirectories) {
    const resolved = await resolveDirectory(target, 'working-directory');
    if (!isRemotePathInsideRoot(realWorkspaceRoot, resolved)) {
      throw agentWorkspaceBoundaryError(
        `The command cannot change its working directory outside workspaceRoot: ${redactSensitiveText(target)}`
      );
    }
  }
  const realpathViolation = await remoteCommandRealpathBoundaryViolation(
    input.command, realWorkspaceRoot, remoteCwd,
    target => realpathForRemoteWrite(session, target)
  );
  if (realpathViolation) {
    const target = redactSensitiveText(realpathViolation.target);
    throw agentWorkspaceBoundaryError(
      `The command cannot write outside workspaceRoot through a symbolic link or unresolved path: ${target}`
    );
  }
  if (!policy.allowed) {
    bridgeOutput?.appendLine(
      `[高危指令拦截] 拒绝执行：${policy.redactedCommand}（规则：${policy.matched}）`
    );
    throw new Error(
      `SAFS denied this high-risk command (rule: ${policy.matched}): ${policy.redactedCommand}`
    );
  }
  if (policy.matched) {
    bridgeOutput?.appendLine(
      `[高危指令放行] 已按配置执行：${policy.redactedCommand}（规则：${policy.matched}）`
    );
  }
  // Explicit, session-only terminal forwarding applies only to Agent task commands.
  // Searches keep their isolated execution path and file operations remain on SFTP.
  const activeTerminal = activeAgentCommandTerminal();
  if (source !== 'remote_search' && source !== 'remote_git' && activeTerminal) {
    // The terminal's own working directory always wins in terminal mode.
    // The Agent-supplied remoteCwd may come from a stale workspace context and
    // must never be used to cd the terminal away from where the user is.
    const terminal = activeTerminal;
    const terminalInfo = terminal ? managedRemoteTerminals.get(terminal) : undefined;
    let terminalCwd = terminalInfo ? liveAgentCommandTerminalCwd(terminal, terminalInfo) : undefined;
    if (!terminalCwd) {
      throw new Error('The selected SAFS terminal is no longer available.');
    }
    const controller = new AbortController();
    const cancellation = token?.onCancellationRequested(() => controller.abort());
    const commandTimeoutMs = settings().get<number>('agentBackendTimeoutMs', 0);
    let timedOut = false;
    const timeout = commandTimeoutMs > 0
      ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, commandTimeoutMs)
      : undefined;
    try {
      const result = await executeWithAgentCommandTerminal(
        mount.name, input.command, terminalCwd, controller.signal, maxOutputBytes
      );
      if (timedOut) throw new Error(`Remote command timed out after ${commandTimeoutMs}ms.`);
      if (result) {
        // 命令本身不会 cd，始终继承终端实时目录；执行结束后回读一次工作区，
        // 使 sudo/su 后首次执行的结果与面板/发布的工作区保持一致。
        const liveCwd = terminalInfo
          ? liveAgentCommandTerminalCwd(terminal, terminalInfo)
          : terminalCwd;
        return {
          remoteCwd: liveCwd ?? terminalCwd,
          ...(retainOutput ? { responseBudget } : {}),
          ...result
        };
      }
    } catch (error) {
      if (timedOut) throw new Error(`Remote command timed out after ${commandTimeoutMs}ms.`);
      throw error;
    } finally {
      if (timeout) clearTimeout(timeout);
      cancellation?.dispose();
    }
  }
  const resolved = resolveMount(await readConfig(), mount);
  requireConfiguredHostLogin(resolved.hostConfig);
  const outputMarker = `__SAFS_COMMAND_OUTPUT_${randomBytes(16).toString('hex')}__`;
  {
    resolved.hostConfig = await resolveStoredHostPassword(context, resolved.hostConfig);
    const controller = new AbortController();
    const cancellation = token?.onCancellationRequested(() => controller.abort());
    // 命令级超时：Agent 挂起时中止远端执行，避免命令在后台无限运行。
    // 与路由器的 forwardTimeoutMs 同源（safs.agentBackendTimeoutMs），保持一致。
    const commandTimeoutMs = settings().get<number>('agentBackendTimeoutMs', 0);
    let timedOut = false;
    const timeout = commandTimeoutMs > 0
      ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, commandTimeoutMs)
      : undefined;
    try {
      const result = await executeSshCommand(
        resolved.hostConfig, resolved.hostConfig.password, remoteCwd, input.command,
        controller.signal, maxOutputBytes, outputMarker
      );
      if (timedOut) {
        throw new Error(`Remote command timed out after ${commandTimeoutMs}ms.`);
      }
      return {
        remoteCwd,
        ...(retainOutput ? { responseBudget } : {}),
        ...result
      };
    } finally {
      if (timeout) clearTimeout(timeout);
      cancellation?.dispose();
    }
  }
}

/** --git-path also resolves correctly for linked worktrees; bundles stay out of the work tree. */
/** Adapt cancellable Git work to the SSH executor while keeping UI operations outside Agent routing. */
async function executeRemoteGitCommand(
  context: vscode.ExtensionContext, mountName: string, remoteCwd: string,
  command: string, signal?: AbortSignal
): Promise<GitResult> {
  signal?.throwIfAborted();
  const cancellation = new vscode.CancellationTokenSource();
  const abort = () => cancellation.cancel();
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const result = await executeRemoteCommand(context, {
      command, mountName, remoteCwd, source: 'remote_git', captureForBackend: true
    }, cancellation.token);
    signal?.throwIfAborted();
    return { exitCode: typeof result.exitCode === 'number' ? result.exitCode : null,
      stdout: String(result.stdout ?? ''), stderr: String(result.stderr ?? ''), truncated: result.truncated === true };
  } finally {
    signal?.removeEventListener('abort', abort);
    cancellation.dispose();
  }
}

async function remoteGitBundlePath(git: RemoteGit, remoteCwd: string): Promise<string> {
  const bundlePath = (await git.run(['rev-parse', '--git-path', `safs-${randomBytes(16).toString('hex')}.bundle`])).trim();
  return path.posix.resolve(remoteCwd, bundlePath);
}

/** 中转包用完即删：远端清理失败只记日志，不影响已完成的中转结果。 */
async function removeRemoteGitTemporaries(session: SftpSession, paths: string[]): Promise<void> {
  for (const temporary of paths) {
    await session.deleteFile(temporary).catch(error => {
      if (error?.code !== 2 && error?.code !== 'ENOENT') {
        bridgeOutput?.appendLine(`[Git] 无法清理临时文件 ${temporary}: ${redactSensitiveText(String(error))}`);
      }
    });
  }
}

async function pushRemoteRepositoryLocally(uri: vscode.Uri, git: RemoteGit, externalSignal?: AbortSignal, externalReport?: (message: string) => void): Promise<void> {
  const head = await git.probe(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);
  if (!head) throw new Error('当前仓库尚无提交，请先暂存文件并创建首次提交后再推送。');
  if ((await git.status()).length) {
    const proceed = await notificationWindow.showWarningMessage(
      '当前仓库有未提交的更改，推送仅包含已有提交。请先提交需要一起推送的更改。',
      { modal: true }, '仅推送已有提交'
    );
    if (proceed !== '仅推送已有提交') return;
  }
  const location = parseRemoteUri(uri.toString());
  const { folder } = await mountAndFolder(location.mountName);
  const remoteCwd = remotePathForUri(folder, location.remotePath);
  const configuration = vscode.workspace.getConfiguration('safs', uri);
  if (!configuration.get<string>('git.pushUrl', '').trim()
    && !(await git.run(['remote'])).trim()) {
    const url = await vscode.window.showInputBox({
      title: '配置远程 Git 地址',
      prompt: '当前仓库尚未配置远程地址，输入后保存为 origin 并继续推送',
      placeHolder: 'https://github.com/owner/repository.git 或 git@github.com:owner/repository.git',
      validateInput: value => {
        try { validatePushUrl(value.trim()); return undefined; }
        catch { return '请输入有效的 HTTPS 或 SSH Git 仓库地址'; }
      }
    });
    if (url === undefined) return;
    await git.run(['remote', 'add', 'origin', url.trim()]);
  }
  const target = await resolvePushTarget(git, configuration.get<string>('git.pushUrl', '').trim() || undefined);
  // 浅克隆的远端只能打出到边界提交为止的 bundle：先问远端要边界，本地照样声明。
  const shallowBoundaries = await resolveShallowBoundaries(git, `refs/heads/${target.branch}`);
  await notificationWindow.withProgress({
    location: vscode.ProgressLocation.Notification, title: 'SAFS：通过本地 Git 推送'
  }, async (progress, cancellation) => {
    const controller = new AbortController();
    const abortExternal = () => controller.abort();
    externalSignal?.addEventListener('abort', abortExternal, { once: true });
    if (externalSignal?.aborted) controller.abort();
    git = git.withSignal(controller.signal);
    const cancelled = cancellation.onCancellationRequested(() => controller.abort());
    const timeoutMs = configuration.get<number>('git.operationTimeoutMs', 0);
    const timeout = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
    try {
      await pushThroughLocalGit({
        storagePath: path.join(vscodeContext.globalStorageUri.fsPath, 'git-relay'),
        target, local: localGitRunner(configuration.get<string>('git.localPath', 'git'),
          message => bridgeOutput?.appendLine(message)),
        shallowBoundaries,
        signal: controller.signal, report: message => { progress.report({ message }); externalReport?.(message); },
        verifyRemote: async () => {
          const ref = `refs/heads/${target.branch}`;
          const expected = target.oid;
          if ((await git.run(['rev-parse', '--verify', `${ref}^{commit}`])).trim() !== expected) {
            throw new Error('中转期间远端引用发生变化，请重试。');
          }
        },
        downloadBundle: async (destination, exclusions) => {
          controller.signal.throwIfAborted();
          const session = await pool.get(folder.hostName);
          const remoteBundle = await remoteGitBundlePath(git, remoteCwd);
          try {
            await createRemoteGitBundle(git, remoteBundle, `refs/heads/${target.branch}`, exclusions);
            controller.signal.throwIfAborted();
            const transferStarted = performance.now();
            const source = await session.readFileStream(remoteBundle, controller.signal);
            let bytes = 0;
            await writeStreamToFile(source, destination, { signal: controller.signal,
              onDelta: delta => { bytes += delta; } });
            operationMetric(message => bridgeOutput?.appendLine(message), 'git.bundle.download', transferStarted, bytes);
          } finally {
            await removeRemoteGitTemporaries(session, [remoteBundle, `${remoteBundle}.lock`]);
          }
        }
      });
      const receipt = successfulPushReceipt(target);
      if (receipt) {
        const previous = vscodeContext.globalState.get<Record<string, SuccessfulPushReceipt>>(
          gitPushReceiptsKey, {}
        );
        const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
        const retained = Object.fromEntries(Object.entries(previous)
          .filter(([, value]) => value.recordedAt >= cutoff));
        retained[receipt.key] = receipt;
        await vscodeContext.globalState.update(gitPushReceiptsKey, retained);
      }
      await recordSuccessfulPush(git, target).catch(error => {
        bridgeOutput?.appendLine(`[Git] 推送成功，但跟踪引用更新失败：${redactSensitiveText(String(error))}`);
        void notificationWindow.showWarningMessage('推送成功，但同步状态更新失败，请重新提取。');
      });
      void notificationWindow.showInformationMessage('SAFS：已通过本地 Git 推送。');
    } catch (error) {
      if (cancellation.isCancellationRequested) throw new Error('Git 操作已取消，请刷新确认仓库状态。');
      if (controller.signal.aborted) throw new Error(`本地 Git 推送超时（${timeoutMs} ms），请刷新目标仓库确认是否已收到提交。`);
      throw new Error(redactSensitiveText(error instanceof Error ? error.message : String(error)));
    } finally { externalSignal?.removeEventListener('abort', abortExternal); cancelled.dispose(); if (timeout) clearTimeout(timeout); }
  });
}

async function pullRemoteRepositoryLocally(uri: vscode.Uri, git: RemoteGit, externalSignal?: AbortSignal, externalReport?: (message: string) => void): Promise<void> {
  const location = parseRemoteUri(uri.toString());
  const { folder } = await mountAndFolder(location.mountName);
  const remoteCwd = remotePathForUri(folder, location.remotePath);
  const configuration = vscode.workspace.getConfiguration('safs', uri);
  const target = await resolvePullTarget(git);
  const previousTracking = (await git.probe(['rev-parse', '--verify', '--quiet', target.tracking]))?.trim();
  // 浅克隆的远端只能打出到边界提交为止的 bundle：先问远端要边界，本地照样声明。
  const shallowBoundaries = await resolveShallowBoundaries(git, `refs/heads/${target.branch}`);
  await notificationWindow.withProgress({
    location: vscode.ProgressLocation.Notification, title: 'SAFS：通过本地 Git 拉取'
  }, async (progress, cancellation) => {
    const controller = new AbortController();
    const abortExternal = () => controller.abort();
    externalSignal?.addEventListener('abort', abortExternal, { once: true });
    if (externalSignal?.aborted) controller.abort();
    git = git.withSignal(controller.signal);
    const cancelled = cancellation.onCancellationRequested(() => controller.abort());
    const timeoutMs = configuration.get<number>('git.operationTimeoutMs', 0);
    const timeout = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
    try {
      const result = await pullThroughLocalGit({
        storagePath: path.join(vscodeContext.globalStorageUri.fsPath, 'git-relay'),
        target, local: localGitRunner(configuration.get<string>('git.localPath', 'git'),
          message => bridgeOutput?.appendLine(message)),
        shallowBoundaries,
        signal: controller.signal, report: message => { progress.report({ message }); externalReport?.(message); },
        verifyRemote: async () => {
          const ref = `refs/heads/${target.branch}`;
          const expected = target.oid;
          if ((await git.run(['rev-parse', '--verify', `${ref}^{commit}`])).trim() !== expected) {
            throw new Error('中转期间远端引用发生变化，请重试。');
          }
        },
        downloadBundle: async (destination, exclusions) => {
          controller.signal.throwIfAborted();
          const session = await pool.get(folder.hostName);
          const remoteBundle = await remoteGitBundlePath(git, remoteCwd);
          try {
            await createRemoteGitBundle(git, remoteBundle, `refs/heads/${target.branch}`, exclusions);
            controller.signal.throwIfAborted();
            const transferStarted = performance.now();
            const source = await session.readFileStream(remoteBundle, controller.signal);
            let bytes = 0;
            await writeStreamToFile(source, destination, { signal: controller.signal,
              onDelta: delta => { bytes += delta; } });
            operationMetric(message => bridgeOutput?.appendLine(message), 'git.bundle.download', transferStarted, bytes);
          } finally {
            await removeRemoteGitTemporaries(session, [remoteBundle, `${remoteBundle}.lock`]);
          }
        },
        deliverBundle: async (source, expected) => {
          controller.signal.throwIfAborted();
          const session = await pool.get(folder.hostName);
          const remoteBundle = await remoteGitBundlePath(git, remoteCwd);
          try {
            const sink = await session.writeFileStream(remoteBundle, {
              create: true, overwrite: false, mode: 0o600
            }, controller.signal);
            const transferStarted = performance.now();
            let bytes = 0;
            await pipeStreams(createReadStream(source), sink, { signal: controller.signal,
              onDelta: delta => { bytes += delta; } });
            operationMetric(message => bridgeOutput?.appendLine(message), 'git.bundle.upload', transferStarted, bytes);
            controller.signal.throwIfAborted();
            // 只更新当前分支的远程跟踪 ref：不套用远端配置里的 mirror / 自定义 refspec。
            try {
              await git.run(['fetch', remoteBundle,
                `+refs/heads/safs-pull:${target.tracking}`]);
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              if (/prerequisite/i.test(message)) throw new Error('远端分支在拉取期间被改写，请重新拉取。');
              throw error;
            }
            const head = (await git.run(['symbolic-ref', '--quiet', 'HEAD'])).trim();
            if (head !== `refs/heads/${target.branch}`) throw new Error('远端已切换分支，已取消合并。');
            await git.run(['merge', '--ff-only', target.tracking]);
            const merged = (await git.run(['rev-parse', '--verify', `refs/heads/${target.branch}^{commit}`])).trim();
            if (merged !== expected) throw new Error('合并后远端分支与预期提交不一致，请检查远端仓库。');
          } finally {
            await removeRemoteGitTemporaries(session, [remoteBundle, `${remoteBundle}.lock`]);
          }
        }
      });
      if (result.status === 'up-to-date' && result.upstreamOid) {
        await git.run(['update-ref', target.tracking, result.upstreamOid,
          previousTracking ?? '0'.repeat(target.oid.length)]);
      }
      void notificationWindow.showInformationMessage(
        result.status === 'up-to-date' ? 'SAFS：已是最新，无需拉取。' : 'SAFS：已通过本地 Git 拉取。');
    } catch (error) {
      if (cancellation.isCancellationRequested) throw new Error('Git 操作已取消，请刷新确认仓库状态。');
      if (controller.signal.aborted) throw new Error(`本地 Git 拉取超时（${timeoutMs} ms），请刷新远端仓库确认是否已更新。`);
      throw new Error(redactSensitiveText(error instanceof Error ? error.message : String(error)));
    } finally { externalSignal?.removeEventListener('abort', abortExternal); cancelled.dispose(); if (timeout) clearTimeout(timeout); }
  });
}

async function fetchRemoteRepositoryLocally(uri: vscode.Uri, git: RemoteGit, externalSignal?: AbortSignal, externalReport?: (message: string) => void): Promise<void> {
  const location = parseRemoteUri(uri.toString());
  const { folder } = await mountAndFolder(location.mountName);
  const remoteCwd = remotePathForUri(folder, location.remotePath);
  const configuration = vscode.workspace.getConfiguration('safs', uri);
  const target = await resolveFetchTarget(git);
  // 浅克隆的远端只能打出到边界提交为止的 bundle：先问远端要边界，本地照样声明。
  const shallowBoundaries = await resolveShallowBoundaries(git, target.tracking);
  await notificationWindow.withProgress({
    location: vscode.ProgressLocation.Notification, title: 'SAFS：通过本地 Git 提取'
  }, async (progress, cancellation) => {
    const controller = new AbortController();
    const abortExternal = () => controller.abort();
    externalSignal?.addEventListener('abort', abortExternal, { once: true });
    if (externalSignal?.aborted) controller.abort();
    git = git.withSignal(controller.signal);
    const cancelled = cancellation.onCancellationRequested(() => controller.abort());
    const timeoutMs = configuration.get<number>('git.operationTimeoutMs', 0);
    const timeout = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
    try {
      const result = await fetchThroughLocalGit({
        storagePath: path.join(vscodeContext.globalStorageUri.fsPath, 'git-relay'),
        target, local: localGitRunner(configuration.get<string>('git.localPath', 'git'),
          message => bridgeOutput?.appendLine(message)),
        shallowBoundaries,
        signal: controller.signal, report: message => { progress.report({ message }); externalReport?.(message); },
        verifyRemote: async () => {
          const ref = target.tracking;
          const expected = target.base;
          if ((await git.run(['rev-parse', '--verify', `${ref}^{commit}`])).trim() !== expected) {
            throw new Error('中转期间远端引用发生变化，请重试。');
          }
        },
        downloadBundle: async (destination, exclusions) => {
          controller.signal.throwIfAborted();
          const session = await pool.get(folder.hostName);
          const remoteBundle = await remoteGitBundlePath(git, remoteCwd);
          try {
            await createRemoteGitBundle(git, remoteBundle, target.tracking, exclusions);
            controller.signal.throwIfAborted();
            const transferStarted = performance.now();
            const source = await session.readFileStream(remoteBundle, controller.signal);
            let bytes = 0;
            await writeStreamToFile(source, destination, { signal: controller.signal,
              onDelta: delta => { bytes += delta; } });
            operationMetric(message => bridgeOutput?.appendLine(message), 'git.bundle.download', transferStarted, bytes);
          } finally {
            await removeRemoteGitTemporaries(session, [remoteBundle, `${remoteBundle}.lock`]);
          }
        },
        deliverBundle: async (source, expected) => {
          controller.signal.throwIfAborted();
          const session = await pool.get(folder.hostName);
          const remoteBundle = await remoteGitBundlePath(git, remoteCwd);
          try {
            const sink = await session.writeFileStream(remoteBundle, {
              create: true, overwrite: false, mode: 0o600
            }, controller.signal);
            const transferStarted = performance.now();
            let bytes = 0;
            await pipeStreams(createReadStream(source), sink, { signal: controller.signal,
              onDelta: delta => { bytes += delta; } });
            operationMetric(message => bridgeOutput?.appendLine(message), 'git.bundle.upload', transferStarted, bytes);
            controller.signal.throwIfAborted();
            // 提取只更新这一条远程跟踪 ref：不动工作区，也不动当前分支。
            try {
              await git.run(['fetch', remoteBundle, `+refs/heads/safs-pull:${target.tracking}`]);
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              if (/prerequisite/i.test(message)) throw new Error('远端跟踪引用在提取期间被改写，请重新提取。');
              throw error;
            }
            const updated = (await git.run(['rev-parse', '--verify', `${target.tracking}^{commit}`])).trim();
            if (updated !== expected) throw new Error('提取后远端跟踪引用与预期提交不一致，请检查远端仓库。');
          } finally {
            await removeRemoteGitTemporaries(session, [remoteBundle, `${remoteBundle}.lock`]);
          }
        },
        updateRef: async oid => {
          controller.signal.throwIfAborted();
          await git.run(['update-ref', target.tracking, oid]);
          const updated = (await git.run(['rev-parse', '--verify', `${target.tracking}^{commit}`])).trim();
          if (updated !== oid) throw new Error('提取后远端跟踪引用与预期提交不一致，请检查远端仓库。');
        }
      });
      void notificationWindow.showInformationMessage(
        result.status === 'up-to-date' ? 'SAFS：远程跟踪引用已是最新。' : 'SAFS：已通过本地 Git 提取上游更新。');
    } catch (error) {
      if (cancellation.isCancellationRequested) throw new Error('Git 操作已取消，请刷新确认仓库状态。');
      if (controller.signal.aborted) throw new Error(`本地 Git 提取超时（${timeoutMs} ms），请稍后重试。`);
      throw new Error(redactSensitiveText(error instanceof Error ? error.message : String(error)));
    } finally { externalSignal?.removeEventListener('abort', abortExternal); cancelled.dispose(); if (timeout) clearTimeout(timeout); }
  });
}

async function remoteSearch(input: RemoteSearchOptions & {
  mountName: string; agentName?: string; captureForBackend?: boolean;
}, token?: vscode.CancellationToken): Promise<unknown> {
  const { folder } = await mountAndFolder(input.mountName);
  const requestedPath = resolveRemotePath(folder, input.path);
  const searchPath = await (await pool.get(folder.hostName)).realpath(requestedPath);
  const search = searchCommand(searchPath, input);
  const result = await executeRemoteCommand(vscodeContext, {
    mountName: input.mountName,
    remoteCwd: currentWorkspacePath(folder),
    source: 'remote_search',
    agentName: input.agentName,
    captureForBackend: input.captureForBackend,
    command: search.command
  }, token);
  const { remoteCwd: _remoteCwd, ...publicResult } = result;
  return { ...searchResult(publicResult, search.mode), mode: search.mode };
}

interface RemoteSearchQuickPickItem extends vscode.QuickPickItem {
  uri: vscode.Uri;
}

function parseRemoteFileNameSearchLines(
  stdout: string, folder: RemoteFolder, searchRoot: string
): RemoteSearchQuickPickItem[] {
  const items: RemoteSearchQuickPickItem[] = [];
  for (const line of stdout.split('\n')) {
    if (!line) continue;
    const remotePath = path.posix.normalize(line);
    const relative = path.posix.relative(searchRoot, remotePath) || path.posix.basename(remotePath);
    const relativeDirectory = path.posix.dirname(relative);
    items.push({
      label: path.posix.basename(remotePath),
      description: relativeDirectory === '.' ? undefined : relativeDirectory,
      detail: remotePath,
      uri: vscode.Uri.parse(folderUri(folder, remotePath))
    });
    if (items.length === 500) break;
  }
  return items;
}

async function searchRemoteDirectory(resource?: vscode.Uri): Promise<void> {
  let mountName: string;
  let searchRoot: string;
  if (resource?.scheme === remoteFileSystemScheme) {
    const location = parseRemoteUri(resource.toString());
    const { folder } = await mountAndFolder(location.mountName);
    mountName = location.mountName;
    searchRoot = remotePathForUri(folder, location.remotePath);
  } else {
    const location = currentRemoteLocation();
    if (!location) throw new Error('请先打开 SAFS 远程目录，或在远程文件夹上右键搜索。');
    mountName = location.mountName;
    searchRoot = location.remotePath;
  }

  const query = await vscode.window.showInputBox({
    title: `在此目录中搜索文件：${searchRoot}`,
    prompt: '输入文件名关键词或通配符',
    placeHolder: '例如 package 或 *.ts',
    ignoreFocusOut: true,
    validateInput: (value) => value.trim() ? undefined : '请输入搜索文本'
  });
  if (!query?.trim()) return;
  const namePattern = /[*?[\]]/.test(query.trim()) ? query.trim() : `*${query.trim()}*`;

  const result = await notificationWindow.withProgress({
    location: vscode.ProgressLocation.Notification,
    title: 'SAFS：正在搜索远程文件名'
  }, (_progress, token) => remoteSearch({
    mountName,
    path: searchRoot,
    query: namePattern,
    mode: 'names',
    ignoreCase: true,
    maxResults: 500,
    captureForBackend: true
  }, token)) as Record<string, unknown>;

  if (result.status === 'error'
      || (!result.stdout && typeof result.stderr === 'string' && result.stderr.trim())) {
    throw new Error(typeof result.stderr === 'string' && result.stderr.trim()
      ? result.stderr.trim() : '远程搜索失败。');
  }
  const { folder } = await mountAndFolder(mountName);
  const items = parseRemoteFileNameSearchLines(
    typeof result.stdout === 'string' ? result.stdout : '', folder, searchRoot
  );
  if (items.length === 0) {
    void notificationWindow.showInformationMessage(`SAFS：未找到“${query.trim()}”。`);
    return;
  }
  const truncated = Number(result.returnedLineCount) > 500 || result.truncated === true;
  const selected = await vscode.window.showQuickPick(items, {
    title: `搜索结果：${query.trim()}${truncated ? '（仅显示前 500 条）' : ''}`,
    placeHolder: `在 ${searchRoot} 中找到 ${items.length}${truncated ? '+' : ''} 条结果`,
    matchOnDescription: true,
    matchOnDetail: true
  });
  if (!selected) return;
  const document = await vscode.workspace.openTextDocument(selected.uri);
  await vscode.window.showTextDocument(document);
}

// ---- Tree View ----

interface HistoryItem {
  type: 'history';
  mountName: string;
  path: string;
}

interface UserItem {
  type: 'user';
  hostName: string;
  user: string;
}

interface HostGroupItem {
  type: 'hostGroup';
  ip: string;
  hosts: HostConfig[];
  displayName: string;
}

type TreeElement = MountConfig | HostGroupItem | UserItem | HistoryItem;

function mountForTreeElement(
  element: MountConfig | HostConfig | HostGroupItem | UserItem
): MountConfig {
  if ('host' in element) return element;
  if ('type' in element && element.type === 'user') {
    return {
      name: element.hostName,
      host: element.hostName,
      remote_path: '.',
      remote_terminal: 'open'
    };
  }
  if ('type' in element && element.type === 'hostGroup') {
    const host = element.hosts[0];
    return { name: host.name, host: host.name, remote_path: '.', remote_terminal: 'open' };
  }
  const host = element as MountConfig | HostConfig;
  return {
    name: host.name,
    host: host.name,
    remote_path: '.',
    remote_terminal: 'open'
  };
}

function groupHostsByIp(
  hosts: HostConfig[], aliases?: Record<string, string>
): HostGroupItem[] {
  const groups = new Map<string, HostGroupItem>();
  for (const host of hosts) {
    const existing = groups.get(host.ip);
    if (existing) existing.hosts.push(host);
    else groups.set(host.ip, {
      type: 'hostGroup',
      ip: host.ip,
      hosts: [host],
      // `name` is the legacy configuration identifier, not necessarily a
      // user-facing host name. Without an explicit alias, the IP is the
      // host label for legacy configurations.
      displayName: aliases?.[host.ip] ?? host.ip
    });
  }
  return [...groups.values()];
}

const MAX_HISTORY_ENTRIES = 10;

async function getDirectoryHistory(
  context: vscode.ExtensionContext
): Promise<Record<string, string[]>> {
  return context.globalState.get<Record<string, string[]>>(directoryHistoryKey, {});
}

async function recordDirectoryHistory(
  context: vscode.ExtensionContext,
  mountName: string,
  remotePath: string
): Promise<void> {
  const history = await getDirectoryHistory(context);
  const entries = history[mountName] ?? [];
  const idx = entries.indexOf(remotePath);
  if (idx >= 0) {
    entries.splice(idx, 1);
  }
  entries.unshift(remotePath);
  if (entries.length > MAX_HISTORY_ENTRIES) entries.length = MAX_HISTORY_ENTRIES;
  history[mountName] = entries;
  await context.globalState.update(directoryHistoryKey, history);
}

async function removeHistoryEntry(
  context: vscode.ExtensionContext,
  mountName: string,
  remotePath: string
): Promise<void> {
  const history = await getDirectoryHistory(context);
  const entries = history[mountName] ?? [];
  const idx = entries.indexOf(remotePath);
  if (idx >= 0) {
    entries.splice(idx, 1);
    history[mountName] = entries;
    await context.globalState.update(directoryHistoryKey, history);
  }
}

const syncedDirectoriesKey = platformStateKey('syncedDirectories');

/**
 * 同步过的目录配对：历史条目据此记住本地副本在哪，也据此识别"重复同步"。
 * 停止同步（关闭本地同步）不清除配对——条目仍然要能打开本地副本；
 * 只有删除历史条目时才一起清掉。
 */
interface SyncedDirectory {
  mountName: string;
  remotePath: string;
  /** 本地镜像目录。 */
  localDir: string;
}

async function getSyncedDirectories(
  context: vscode.ExtensionContext
): Promise<SyncedDirectory[]> {
  return context.globalState.get<SyncedDirectory[]>(syncedDirectoriesKey, []);
}

async function recordSyncedDirectory(
  context: vscode.ExtensionContext, entry: SyncedDirectory
): Promise<void> {
  const entries = await getSyncedDirectories(context);
  const next = entries.filter((candidate) =>
    candidate.mountName !== entry.mountName || candidate.remotePath !== entry.remotePath);
  next.unshift(entry);
  await context.globalState.update(syncedDirectoriesKey, next);
}

/** 配对表的同步读取：globalState 本身是内存态，树视图构建时可以不等 Promise。 */
function syncedDirectoryFor(
  context: vscode.ExtensionContext, mountName: string, remotePath: string
): SyncedDirectory | undefined {
  return context.globalState.get<SyncedDirectory[]>(syncedDirectoriesKey, []).find(
    (entry) => entry.mountName === mountName && entry.remotePath === remotePath
  );
}

/** 按本地路径找配对：精确命中优先，其次是最具体的包含它的镜像（子目录）。 */
async function findSyncedDirectoryByLocal(
  context: vscode.ExtensionContext, localDir: string
): Promise<{ entry: SyncedDirectory; covering: boolean } | undefined> {
  const resolved = path.resolve(localDir);
  const best = (await getSyncedDirectories(context))
    .map((entry) => ({ entry, root: path.resolve(entry.localDir) }))
    .filter(({ root }) => {
      const relative = path.relative(root, resolved);
      return relative === '' || (!relative.startsWith(`..${path.sep}`)
        && relative !== '..' && !path.isAbsolute(relative));
    })
    .sort((left, right) => right.root.length - left.root.length)[0];
  return best ? { entry: best.entry, covering: best.root !== resolved } : undefined;
}

async function removeSyncedDirectory(
  context: vscode.ExtensionContext, mountName: string, remotePath: string
): Promise<void> {
  const entries = await getSyncedDirectories(context);
  const next = entries.filter(
    (entry) => entry.mountName !== mountName || entry.remotePath !== remotePath
  );
  if (next.length !== entries.length) {
    await context.globalState.update(syncedDirectoriesKey, next);
  }
}

/**
 * 记录旧名 → 当前名并持久化：旧名字的 `safs://` URI（已保存的窗口、标签页、最近
 * 打开）仍然解析到当前配置，改名后不需要重新打开远程窗口。
 */
async function rememberMountAliases(aliases: Map<string, string>): Promise<void> {
  if (aliases.size === 0) return;
  for (const [from, to] of aliases) {
    mountRenames.set(from, to);
    // 链式改名（x → old、old → new）时把旧键一起指到最新名字。
    for (const [key, value] of mountRenames) {
      if (value === from && key !== from) mountRenames.set(key, to);
    }
  }
  await vscodeContext.globalState.update(mountRenamesKey, Object.fromEntries(mountRenames));
}

async function rememberMountRenames(renamed: Map<string, string>): Promise<void> {
  if (renamed.size === 0) return;
  await rememberMountAliases(renamed);
  bridgeOutput?.info(
    `[配置] 主机改名：${[...renamed].map(([from, to]) => `${from} → ${to}`).join('；')}`
  );
}

function managedMixedRoots() {
  const file = vscode.workspace.workspaceFile;
  const roots = vscode.workspace.workspaceFolders;
  if (file?.scheme !== 'file' || !isManagedWorkspace(vscodeContext.globalStorageUri.fsPath, file.fsPath)
    || roots?.length !== 2 || roots[0].uri.scheme !== 'file' || roots[1].uri.scheme !== remoteFileSystemScheme
    || path.relative(path.join(os.homedir(), '.safs', 'remote_workspace'), path.dirname(roots[0].uri.fsPath))) return undefined;
  return { local: roots[0].uri.fsPath, remote: roots[1].uri };
}

/** Update legacy SAFS workspace URIs without converting single-folder windows to untitled workspaces. */
async function refreshRemoteWorkspaceNames(): Promise<void> {
  const mixed = managedMixedRoots();
  // Reopening a single URI here would discard unrelated folders in a saved
  // or untitled user workspace. Only SAFS owns the generated two-root layout.
  if (vscode.workspace.workspaceFile && !mixed) return;
  await refreshWorkspaceUri(vscode.workspace.workspaceFolders ?? [], folder => {
    let location: RemoteUriLocation;
    try {
      location = parseRemoteUri(folder.uri.toString());
    } catch {
      return undefined;
    }
    const remoteFolder = registry?.get(location.mountName);
    if (!remoteFolder) return undefined;
    if (mixed && !isWorkspaceUriPath(remoteFolder, location.remotePath)) return undefined;
    const remotePath = remotePathForUri(remoteFolder, location.remotePath);
    setRemoteWorkspaceDisplayRoot(remoteFolder, remotePath);
    return vscode.Uri.parse(mixed ? labeledUri(remoteFolder, remotePath) : folderUri(remoteFolder, remotePath));
  }, async (folder, desired, options) => {
    bridgeOutput?.info(`[工作区] 更新远程工作区显示名：${folder.name} → ${desired.authority}`);
    const location = parseRemoteUri(desired.toString());
    const remote = registry.get(location.mountName);
    if (remote) await openRemoteWorkspace(remote, remotePathForUri(remote, location.remotePath), options, !!mixed);
  }, !!mixed);
}

/**
 * 会话中途改名的收尾：registry / pool / 同步任务都以配置名为键，只改 config.json
 * 会让已打开的远程目录和正在跑的同步抱着旧键失效，所以这里统一重挂，并给新键补一份
 * ready 标记（协调文件是按名字哈希的，改名后旧标记对新键无效）。
 */
async function applyMountRenames(renamed: Map<string, string>): Promise<void> {
  await renameLiveMounts(renamed, { registry, pool, syncManager, syncCoordinator });
}

/**
 * 兼容已经保存的 `safs://` URI（窗口、标签页、最近打开），登记两类别名：
 *
 * - 历史命名规则下的旧配置名：`账号_别名`、`账号_IP`、`别名@账号`、`IP@账号`；
 * - 名字对应的 authority 转义形式（`192.0.2.10(alice)` → `192.0.2.10_alice`），
 *   因为 VS Code 会把 URI query 里的 `=` 转义掉，`?mount=` 不保证取得到。
 *
 * 只登记当前不存在的名字，不会遮蔽任何现有配置。
 */
async function registerMountAliases(): Promise<void> {
  let config: BridgeConfig;
  try {
    config = await readConfig();
  } catch {
    // 配置缺失或损坏由原有流程提示，这里静默跳过。
    return;
  }
  await rememberMountAliases(collectMountAliases(config));
  const mixed = managedMixedRoots();
  if (!mixed) return;
  const stored = parseRemoteUri(mixed.remote.toString()).mountName;
  if (config.mounts.some(mount => mount.name === stored)) return;
  const recovered = await recoverMixedMount(mixed.local, config);
  if (recovered) await rememberMountAliases(new Map([[stored, recovered]]));
}

/** Generate the configuration identifier used by the hierarchical view. */
async function normalizeHierarchicalConfigNames(
  context: vscode.ExtensionContext, suppliedConfig?: BridgeConfig
): Promise<void> {
  const config = suppliedConfig ?? await (async () => {
    await ensureConfigFile(configPath());
    return loadConfig(configPath());
  })();
  const renamed = normalizeHostNames(config);
  await rememberMountRenames(renamed);
  await applyMountRenames(renamed);
  if (renamed.size > 0) {
    // 会话中途改名（重命名主机、增删账号）时，已打开窗口的 URI 也要立刻换掉。
    void refreshRemoteWorkspaceNames().catch(
      (error) => logAsyncFailure('刷新远程工作区名称失败', error)
    );
  }
  if (renamed.size === 0) {
    // Parsing legacy configs derives mounts and their stable workspace IDs.
    // Persist them even when no host name needed renaming, otherwise the new
    // view would keep regenerating IDs without ever recording them.
    await saveConfig(configPath(), config);
    lastReadConfig = config;
    return;
  }

  config.mounts = config.mounts.map((mount) => ({
    ...mount,
    name: renamed.get(mount.name) ?? mount.name,
    host: renamed.get(mount.host) ?? mount.host
  }));
  await saveConfig(configPath(), config);
  lastReadConfig = config;

  await migrateConfigRenameState(context, renamed);
}

/** Resolve stale persisted sync names against the config loaded for this window. */
function resolveRestoredSyncMountName(mountName: string, config: BridgeConfig): string | undefined {
  const configured = new Set(config.mounts.map((mount) => mount.name));
  if (configured.has(mountName)) return mountName;

  let alias = mountRenames.get(mountName);
  const visited = new Set<string>();
  while (alias && !visited.has(alias)) {
    if (configured.has(alias)) return alias;
    visited.add(alias);
    alias = mountRenames.get(alias);
  }

  const aliasHosts = config.hosts.filter((host) =>
    mountAliasCandidates(host, config.host_aliases).includes(mountName)
  );
  const aliasMounts = config.mounts.filter((mount) =>
    aliasHosts.some((host) => host.name === mount.host)
  );
  if (aliasMounts.length === 1) return aliasMounts[0].name;

  // Older aliases such as "wsl1(root)" cannot be regenerated after the host
  // alias changes. Recover only when the account identifies one current mount.
  const account = /\(([^()]*)\)$/.exec(mountName)?.[1];
  if (!account) return undefined;
  const accountMounts = config.mounts.filter((mount) =>
    config.hosts.some((host) => host.name === mount.host && host.user === account)
  );
  return accountMounts.length === 1 ? accountMounts[0].name : undefined;
}

async function migrateConfigRenameState(context: vscode.ExtensionContext, renamed: Map<string, string>): Promise<void> {
  if (!renamed.size) return;
  const history = renameDirectoryHistory(await getDirectoryHistory(context), renamed, MAX_HISTORY_ENTRIES);
  if (history) await context.globalState.update(directoryHistoryKey, history);

  const enabledMounts = context.globalState.get<string[]>(aiForwardMountsKey, []);
  const migratedEnabledMounts = renameEnabledMounts(enabledMounts, renamed);
  if (migratedEnabledMounts.some((name, index) => name !== enabledMounts[index])) {
    await context.globalState.update(aiForwardMountsKey, migratedEnabledMounts);
  }

  const syncTasks = context.globalState.get<RemoteSyncTask[]>(syncTasksKey, []);
  const migratedSyncTasks = renameMountEntries(syncTasks, renamed);
  if (JSON.stringify(syncTasks) !== JSON.stringify(migratedSyncTasks)) {
    await context.globalState.update(syncTasksKey, migratedSyncTasks);
  }

  const syncedDirectories = await getSyncedDirectories(context);
  const migratedSyncedDirectories = renameMountEntries(syncedDirectories, renamed);
  if (JSON.stringify(syncedDirectories) !== JSON.stringify(migratedSyncedDirectories)) {
    await context.globalState.update(syncedDirectoriesKey, migratedSyncedDirectories);
  }
}

class RemoteFoldersProvider implements vscode.TreeDataProvider<TreeElement> {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.emitter.event;

  constructor(private readonly context: vscode.ExtensionContext) {
    // The hierarchical view is the canonical view. Normalize legacy host
    // names on startup so restored configurations are immediately represented
    // by the new host/account tree.
    // 分层视图是唯一视图（旧的分组/平铺切换已移除），上下文键供菜单 when 使用。
    void this.updateViewContext();
    // 配置名归一化已在 activate 里 await 完成（改名+迁移都要先于窗口恢复），
    // 这里只需要把结果画出来，避免每次激活把 config.json 重写两遍。
    this.refresh();
  }

  refresh(): void {
    this.emitter.fire();
  }

  private async updateViewContext(): Promise<void> {
    await vscode.commands.executeCommand('setContext', 'safs.hierarchicalView', true);
  }

  getTreeItem(element: TreeElement): vscode.TreeItem {
    if ('type' in element && element.type === 'history') {
      return this.getHistoryTreeItem(element);
    }
    if ('type' in element && element.type === 'hostGroup') {
      return this.getHostGroupTreeItem(element);
    }
    if ('type' in element && element.type === 'user') {
      return this.getUserTreeItem(element);
    }
    return this.getMountTreeItem(element as MountConfig);
  }

  private getHostGroupTreeItem(group: HostGroupItem): vscode.TreeItem {
    const host = group.hosts[0];
    const connectionState = pool.state(host.name);
    const connected = group.hosts.some((candidate) =>
      registry.get(candidate.name) !== undefined && pool.state(candidate.name) === 'connected'
    );
    const item = new vscode.TreeItem(group.displayName);
    const connectionLabel = connected
      ? '已连接'
      : connectionState === 'connecting' || connectionState === 'reconnecting'
        ? '连接中'
        : connectionState === 'error' ? '连接错误' : '未连接';
    item.contextValue = 'safs.host.safs.hostGroup';
    item.iconPath = new vscode.ThemeIcon('server');
    item.tooltip = new vscode.MarkdownString([
      `**${group.displayName}**`,
      '',
      `IP：\`${group.ip}\``,
      group.hosts.length === 1
        ? `账号：\`${host.user || '未配置'}\``
        : `账号：${group.hosts.map((candidate) => `\`${candidate.user || '未配置'}\``).join('、')}`,
      '',
      `SFTP：${connectionLabel}`,
      '',
      '展开可查看账号和历史远程主机目录。'
    ].join('\n'));
    item.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
    return item;
  }

  private getMountTreeItem(mount: MountConfig): vscode.TreeItem {
    const connectionState = pool.state(mount.host);
    const connected = registry.get(mount.name) !== undefined && connectionState === 'connected';
    const aiForwarded = this.context.globalState
      .get<string[]>(aiForwardMountsKey, []).includes(mount.name);
    const forwarding = discoverAgentWorkspaces().some(workspace =>
      workspace.mountName === mount.name
      && (!workspace.agentInterface || workspace.agentInterface === agentInterface())
      && (workspace.background ? forwardsOnActivation() : aiForwarded)
    );
    const forwardingError = forwardingRecoveryError?.mountName === mount.name || !!cliSetupError;
    const item = new vscode.TreeItem(mount.name);
    const connectionLabel = connected
      ? '已连接'
      : connectionState === 'connecting' || connectionState === 'reconnecting'
        ? '连接中'
        : connectionState === 'error' ? '连接错误' : '未连接';
    item.description = forwarding ? 'Agent 转发中'
      : forwardingError ? 'Agent 转发错误' : aiForwarded ? '' : 'Agent 未连接';
    item.iconPath = new vscode.ThemeIcon(
      'circle-filled',
      new vscode.ThemeColor(forwarding ? 'testing.iconPassed'
        : forwardingError ? 'testing.iconFailed' : aiForwarded ? 'testing.iconQueued' : 'disabledForeground')
    );
    item.contextValue = [
      'safs.connection',
      connected ? 'connected' : 'disconnected',
      aiForwarded ? 'aiEnabled' : 'aiDisabled',
      aiForwarded && forwardingError && !forwarding ? 'forwardingFailed' : 'forwardingIdle'
    ].join('.');
    item.tooltip = new vscode.MarkdownString([
      `**${mount.name}**`,
      '',
      `Host: \`${mount.host}\``,
      `Remote: \`${mount.remote_path}\``,
      '',
      `SFTP：${connectionLabel}`,
      forwarding
        ? 'Agent 转发：转发中'
        : forwardingError
          ? 'Agent 转发：发生错误，请重启转发'
        : aiForwarded
          ? 'Agent 转发：已启用'
          : 'Agent 转发：已关闭',
      '',
      '展开可查看历史远程主机目录。'
    ].join('\n'));
    item.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
    return item;
  }

  private getHistoryTreeItem(item: HistoryItem): vscode.TreeItem {
    const treeItem = new vscode.TreeItem(item.path);
    const syncTask = historySyncTask(item);
    const savedLocalDir = syncedDirectoryFor(this.context, item.mountName, item.path)?.localDir;
    treeItem.contextValue = `safs.history.${syncTask ? 'syncEnabled' : 'syncDisabled'}`;
    treeItem.iconPath = new vscode.ThemeIcon(syncTask ? 'sync' : 'folder');
    treeItem.tooltip = syncTask
      ? `${item.path}\n本地副本：${syncTask.localDir}\n同步已开启，点击打开本地副本。`
      : savedLocalDir ? `${item.path}\n同步已关闭，点击打开远程目录。\n保留的本地副本：${savedLocalDir}` : item.path;
    treeItem.command = {
      command: 'safs.openHistoryItem',
      title: '打开历史目录',
      arguments: [item]
    };
    return treeItem;
  }

  private getUserTreeItem(item: UserItem): vscode.TreeItem {
    const treeItem = new vscode.TreeItem(item.user || '未配置账号');
    const connectionState = pool.state(item.hostName);
    const connected = registry.get(item.hostName) !== undefined
      && connectionState === 'connected';
    const aiForwarded = this.context.globalState
      .get<string[]>(aiForwardMountsKey, []).includes(item.hostName);
    const forwarding = discoverAgentWorkspaces().some(workspace =>
      workspace.mountName === item.hostName
      && (!workspace.agentInterface || workspace.agentInterface === agentInterface())
      && (workspace.background ? forwardsOnActivation() : aiForwarded)
    );
    const forwardingError = forwardingRecoveryError?.mountName === item.hostName || !!cliSetupError;
    treeItem.description = forwarding ? 'Agent 转发中'
      : forwardingError ? 'Agent 转发错误' : aiForwarded ? '' : 'Agent 未连接';
    treeItem.iconPath = new vscode.ThemeIcon('account');
    treeItem.contextValue = item.user.trim()
      ? [
        'safs.connection', 'safs.user',
        connected ? 'connected' : 'disconnected',
        aiForwarded ? 'aiEnabled' : 'aiDisabled',
        aiForwarded && forwardingError && !forwarding ? 'forwardingFailed' : 'forwardingIdle'
      ].join('.')
      : 'safs.user.missingCredentials';
    treeItem.tooltip = item.user
      ? `SSH 账号：${item.user}\n配置：${item.hostName}`
      : '点击新增账号，也可点击主机旁的 +。';
    if (!item.user.trim()) {
      const host = lastReadConfig?.hosts.find(candidate => candidate.name === item.hostName);
      treeItem.command = {
        command: 'safs.addHostCredentials', title: '新增账号', arguments: [host]
      };
    }
    treeItem.collapsibleState = item.user.trim()
      ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None;
    return treeItem;
  }

  async getChildren(element?: TreeElement): Promise<TreeElement[]> {
    if (element && 'type' in element && element.type === 'history') {
      return [];
    }
    if (element && 'type' in element && element.type === 'user') {
      const history = await getDirectoryHistory(this.context);
      return (history[element.hostName] ?? []).map((path) => ({
        type: 'history' as const, mountName: element.hostName, path
      }));
    }
    if (element && 'type' in element && element.type === 'hostGroup') {
      return element.hosts.map((host) => ({
        type: 'user' as const,
        hostName: host.name,
        user: host.user
      }));
    }
    if (element && !('type' in element)) {
      const mount = element as MountConfig;
      const history = await getDirectoryHistory(this.context);
      const entries = history[mount.name] ?? [];
      return entries.map((path) => ({
        type: 'history' as const,
        mountName: mount.name,
        path
      }));
    }
    try {
      const config = await readConfig();
      await vscode.commands.executeCommand(
        'setContext', 'safs.hasNoMounts', config.mounts.length === 0
      );
      return groupHostsByIp(config.hosts, config.host_aliases);
    } catch {
      return lastReadConfig ? groupHostsByIp(lastReadConfig.hosts, lastReadConfig.host_aliases) : [];
    }
  }

  getParent(element: TreeElement): TreeElement | undefined {
    if ('type' in element && element.type === 'user') {
      const host = lastReadConfig?.hosts.find((candidate) => candidate.name === element.hostName);
      if (!host || !lastReadConfig) return undefined;
      return groupHostsByIp(lastReadConfig.hosts, lastReadConfig.host_aliases)
        .find((group) => group.ip === host.ip);
    }
    if ('type' in element && element.type === 'history') {
      if (!lastReadConfig) return undefined;
      const host = lastReadConfig.hosts.find((candidate) => candidate.name === element.mountName);
      return host ? { type: 'user', hostName: host.name, user: host.user } : undefined;
    }
    return undefined;
  }
}

// ---- Workspace restore ----

async function restoreRemoteWorkspaces(): Promise<void> {
  const folders = vscode.workspace.workspaceFolders?.filter(
    (folder) => folder.uri.scheme === remoteFileSystemScheme
  ) ?? [];
  if (folders.length === 0) return;
  const config = await readConfig();
  for (const workspace of folders) {
    try {
      const location = parseRemoteUri(workspace.uri.toString());
      const mount = config.mounts.find((candidate) => candidate.name === location.mountName);
      if (!mount) continue;
      const folder = await ensureFolder(mount);
      if (!isWorkspaceUriPath(folder, location.remotePath)) {
        output.appendLine(
          `工作区使用不受支持的旧 URI，请从 SAFS 面板重新打开：${mount.name}`
        );
        continue;
      }
      const openedRemotePath = remotePathForUri(folder, location.remotePath);
      await writeLastRemoteDirectory(
        localRootForFolder(folder), folder.remoteRoot, openedRemotePath
      );
      if (mount.remote_terminal === 'open') {
        // 标记：本次自动连接后，首次远程文件激活时无条件跟随其目录（标签页恢复）。
        restoredFileSyncPending.add(mount.name);
        await openTerminal(vscodeContext, mount, openedRemotePath);
        // 非阻塞补检，覆盖“文件先激活、终端后创建/事件先于监听器注册”的时序。
        deferRestoreFollow(mount.name);
      }
    } catch (error) {
      // 单个挂载恢复失败（口令取消、连接异常）不阻断其余挂载的恢复。
      const detail = error instanceof Error ? error.message : String(error);
      bridgeOutput?.appendLine(`[工作区恢复] ${workspace.uri.toString()}: ${detail}`);
    }
  }
}

/**
 * 同步镜像以 file:// 工作区打开，不会进入 restoreRemoteWorkspaces。
 * 根据持久化同步任务把本地根映射回远程 cwd，恢复与远程工作区一致的自动终端。
 */
async function restoreSyncedLocalWorkspaceTerminal(): Promise<void> {
  const localRoots = (vscode.workspace.workspaceFolders ?? [])
    .filter((folder) => folder.uri.scheme === 'file')
    .map((folder) => path.resolve(folder.uri.fsPath));
  if (localRoots.length === 0 || !syncManager) return;
  const task = syncManager.list().find((candidate) =>
    localRoots.includes(path.resolve(candidate.localDir))
  );
  if (!task || !await syncCoordinator?.isReady(
    task.mountName, task.remotePath, task.localDir
  )) return;
  const config = await readConfig();
  const mount = config.mounts.find((candidate) => candidate.name === task.mountName);
  if (!mount || mount.remote_terminal !== 'open') return;
  await openTerminal(vscodeContext, mount, task.remotePath);
}

const workspaceRecoveryBlocked = new Set<string>();
const workspaceRecoveryPending = new Set<string>();
let restoringRemoteWorkspaces = false;

async function preloadRemoteWorkspaces(force = false): Promise<void> {
  const workspaces = vscode.workspace.workspaceFolders?.filter(
    (folder) => folder.uri.scheme === remoteFileSystemScheme
  ) ?? [];
  if (workspaces.length === 0) return;
  const config = await readConfig();
  for (const workspace of workspaces) {
    try {
      const location = parseRemoteUri(workspace.uri.toString());
      const mount = config.mounts.find((candidate) => candidate.name === location.mountName);
      if (!mount) continue;
      if (!force && (workspaceRecoveryBlocked.has(mount.name)
        || (registry.get(mount.name) && pool.state(mount.host) === 'connected'))) continue;
      const recovering = workspaceRecoveryPending.has(mount.name);
      await ensureFolder(mount);
      workspaceRecoveryBlocked.delete(mount.name);
      workspaceRecoveryPending.delete(mount.name);
      provider?.refresh(workspace.uri);
      if (recovering && mount.remote_terminal === 'open') {
        const remotePath = remotePathForUri(registry.get(mount.name)!, location.remotePath);
        await openTerminal(vscodeContext, mount, remotePath);
      }
    } catch (error) {
      const mountName = parseRemoteUri(workspace.uri.toString()).mountName;
      if (isConnectionError(error)) workspaceRecoveryPending.add(mountName);
      else workspaceRecoveryBlocked.add(mountName);
      // A broken/stale workspace folder must not block the rest of the
      // window or pop an error dialog on every startup.
      const detail = error instanceof Error ? error.message : String(error);
      bridgeOutput?.appendLine(`[工作区预载] ${workspace.uri.toString()}: ${detail}`);
    }
  }
}

async function editHostCredentials(context: vscode.ExtensionContext, element?: MountConfig | HostConfig | UserItem): Promise<void> {
  const config = await readConfig();
  const requested = element ? mountForTreeElement(element).host : undefined;
  const name = requested ?? (await vscode.window.showQuickPick(
    config.hosts.filter(host => host.user).map(host => ({ label: host.name, description: `${host.user}@${host.ip}:${host.port ?? 22}` })),
    { title: '修改登录凭据', placeHolder: '选择账号' }
  ))?.label;
  const host = config.hosts.find(candidate => candidate.name === name);
  if (!host) return;
  const auth = await selectAuthentication(`修改登录凭据：${host.name}`);
  if (!auth) return;
  host.auth = auth;
  delete host.private_key_path;
  await context.secrets.delete(hostPasswordKey(host));
  sessionPasswords.delete(hostPasswordKey(host));
  delete host.password;
  await saveConfig(configPath(), config);
  lastReadConfig = config;
  void notificationWindow.showInformationMessage('SAFS：认证方式已更新，下次连接时输入密码或选择私钥。');
}

// ---- Status ----

async function showStatus(): Promise<void> {
  const config = await readConfig();
  output.clear();
  for (const mount of config.mounts) {
    const folder = registry.get(mount.name);
    const state = pool.state(mount.host);
    output.appendLine(
      `${mount.name}: ${state}; host=${mount.host}; remote=${
        folder?.remoteRoot ?? mount.remote_path
      }${pool.error(mount.host) ? `; error=${pool.error(mount.host)?.message}` : ''}`
    );
  }
  output.show(true);
}

// ---- Delete Config ----

/**
 * 配置被删掉之后清场：停掉它的同步任务、去掉历史目录与本地副本配对。
 *
 * 否则同步任务会留在全局状态里对着不存在的挂载按退避一直重试，而树上已经没有
 * 这个节点、用户也没法再停它。
 */
async function forgetMountState(mountNames: string[]): Promise<void> {
  for (const mountName of mountNames) {
    for (const task of [...(syncManager?.list() ?? [])]) {
      if (task.mountName === mountName) await stopSync(mountName, task.remotePath);
    }
    const history = await getDirectoryHistory(vscodeContext);
    if (history[mountName]) {
      delete history[mountName];
      await vscodeContext.globalState.update(directoryHistoryKey, history);
    }
    for (const entry of await getSyncedDirectories(vscodeContext)) {
      if (entry.mountName === mountName) {
        await removeSyncedDirectory(vscodeContext, mountName, entry.remotePath);
      }
    }
  }
}

async function deleteConfig(mount: MountConfig): Promise<void> {
  const connected = registry.get(mount.name) !== undefined;
  const confirmMessage = connected
    ? `"${mount.name}" 的 SFTP 连接已连接，删除配置需先断开连接。是否断开并删除该配置？`
    : `确定删除"${mount.name}"配置吗？`;
  const confirmButton = connected ? '断开并删除' : '删除';
  if (!await confirmDelete(notificationWindow.showWarningMessage, confirmMessage, confirmButton)) return;
  if (connected) await disconnect(mount);
  const config = await readConfig();
  const removedHost = config.hosts.find(host => host.name === mount.host);
  removeAccountConfig(config, mount.name);
  await saveConfig(configPath(), config);
  if (removedHost && !config.hosts.some(host => hostPasswordKey(host) === hostPasswordKey(removedHost))) {
    await vscodeContext.secrets.delete(hostPasswordKey(removedHost));
    sessionPasswords.delete(hostPasswordKey(removedHost));
  }
  const enabled = new Set(
    vscodeContext.globalState.get<string[]>(aiForwardMountsKey, [])
  );
  if (enabled.delete(mount.name)) {
    await vscodeContext.globalState.update(aiForwardMountsKey, [...enabled]);
  }
  await forgetMountState([mount.name]);
}

/** 删除整个主机分组：同一 IP 下的所有账号（各带自己的挂载配置）一起删掉。 */
async function deleteHostGroup(group: HostGroupItem): Promise<void> {
  const hostNames = group.hosts.map((host) => host.name);
  const accounts = group.hosts.map((host) => host.user || '未配置账号').join('、');
  const connected = hostNames.filter((name) => registry.get(name) !== undefined);
  const confirmMessage = connected.length > 0
    ? `主机"${group.displayName}"的 ${hostNames.length} 个账号（${accounts}）仍在使用中，`
      + '删除配置需先断开连接。是否断开并删除？'
    : `确定删除主机"${group.displayName}"的 ${hostNames.length} 个账号配置吗？（${accounts}）`;
  const confirmButton = connected.length > 0 ? '断开并删除' : '删除';
  if (!await confirmDelete(notificationWindow.showWarningMessage, confirmMessage, confirmButton)) return;
  for (const name of connected) {
    await disconnect({ name, host: name, remote_path: '.', remote_terminal: 'open' });
  }
  const config = await readConfig();
  removeHostGroupAccounts(config, hostNames);
  await saveConfig(configPath(), config);
  const enabled = new Set(vscodeContext.globalState.get<string[]>(aiForwardMountsKey, []));
  const cleared = hostNames.filter((name) => enabled.delete(name));
  if (cleared.length > 0) {
    await vscodeContext.globalState.update(aiForwardMountsKey, [...enabled]);
  }
  for (const host of group.hosts) {
    await vscodeContext.secrets.delete(hostPasswordKey(host));
    sessionPasswords.delete(hostPasswordKey(host));
  }
  await forgetMountState(hostNames);
}

/**
 * 「删除配置」入口：账号/挂载各删自己那条配置。
 *
 * 主机节点的整组删除是单独的命令（`safs.deleteHostGroup`，行内 🗑 + 确认框列出
 * 该 IP 下的所有账号），这里只负责账号/挂载那一条。
 */
async function deleteConfigItem(
  element: MountConfig | HostConfig | UserItem
): Promise<void> {
  await deleteConfig(mountForTreeElement(element));
}

// ---- AI Agent Forwarding (aligned with main) ----

async function forwardedFolders(context: vscode.ExtensionContext): Promise<import('./agent/agent-backend').RemoteFolderInfo[]> {
  const config = await readConfig();
  const enabled = new Set(context.globalState.get<string[]>(aiForwardMountsKey, []));
  const current = currentRemoteLocation();
  return Promise.all(config.mounts
    .filter((mount) => enabled.has(mount.name))
    .map(async (mount) => {
      const folder = await ensureFolder(mount);
      const workspacePath = current?.mountName === mount.name
        ? currentWorkspacePath(folder)
        : folder.defaultRemotePath ?? folder.remoteRoot;
      return {
        name: mount.name,
        workspaceUri: folderUri(folder, workspacePath),
        workspaceRoot: workspacePath,
        host: mount.host
      };
    })
  );
}

async function publishMcpWorkspace(context: vscode.ExtensionContext): Promise<void> {
  const location = hasRemoteWorkspaceContext() ? currentRemoteLocation() : undefined;
  const terminal = activeAgentCommandTerminal();
  const info = terminal ? managedRemoteTerminals.get(terminal) : undefined;
  const mountName = info?.mount.name ?? location?.mountName;
  const enabled = context.globalState.get<string[]>(aiForwardMountsKey, []);
  if (!mountName || !enabled.includes(mountName)) return;
  await ensureAgentMcpRouter(context);
  if (!mcpServer || !mcpServer.running) await ensureAgentMcpServer(context);
  if (!mcpServer?.running || !mcpRouter?.available) return;
  const config = await readConfig(); const mount = config.mounts.find((item) => item.name === mountName); if (!mount) return;
  const folder = await ensureFolder(mount);
  const root = activeAgentCommandTerminal() && agentCommandTerminalCwd ? agentCommandTerminalCwd : currentWorkspacePath(folder);
  await agentWorkspacePublisher.publish({
    focused: vscode.window.state.focused, execution: 'remote', workspaceUri: folderUri(folder, root),
    mountName, workspaceRoot: root, host: mount.host,
    hostName: config.host_aliases?.[resolveMount(config, mount).hostConfig.ip] ?? resolveMount(config, mount).hostConfig.ip,
    user: resolveMount(config, mount).hostConfig.user, mcpUrl: mcpServer.url,
    agentInterface: 'mcp',
    ...(activeAgentCommandTerminal() ? { terminalCommandOnly: true as const } : {})
  });
}

async function agentBackendToken(context: vscode.ExtensionContext): Promise<string> {
  let token = await context.secrets.get(agentBackendTokenSecret);
  if (!token) {
    token = randomBytes(24).toString('hex');
    await context.secrets.store(agentBackendTokenSecret, token);
  }
  return token;
}

async function agentMcpToken(context: vscode.ExtensionContext): Promise<string> {
  let token = await context.secrets.get(agentMcpTokenSecret);
  if (!token) { token = randomBytes(24).toString('hex'); await context.secrets.store(agentMcpTokenSecret, token); }
  return token;
}

function configuredMcpRouterPort(): number {
  return agentHttpRouterPort(platformAdapter.kind, settings().get<number>('agentHttpRouterPort', 0));
}

function streamableHttpMcpInstallPrompt(url: string): string {
  return `Install a user-level Streamable HTTP MCP server named "safs" with this URL: ${url}\nAfter installation, restart the Agent.`;
}
function streamableHttpMcpUninstallPrompt(): string {
  return 'Uninstall the user-level MCP server named "safs". Remove only that MCP entry, then restart the Agent.';
}

function auditBackendTool(entry: {
  toolName: string; input: Record<string, unknown>;
  agentName?: string;
}): void {
  void appendBackendToolLog(entry).catch((error) => {
    bridgeOutput?.appendLine(
      `[CLI 工具日志] 写入失败：${error instanceof Error ? error.message : String(error)}`
    );
  });
}

function selectedMcpToolProfile(): 'full' | 'core' {
  return settings().get<'full' | 'core'>('agentMcpToolProfile', 'full');
}

function routerMcpToolProfile(): 'full' | 'core' {
  return selectedMcpToolProfile();
}

async function ensureAgentMcpServer(context: vscode.ExtensionContext): Promise<AgentMcpServer> {
  if (!agentMcpModeEnabled) throw new Error('SAFS MCP 模式已弃用并停用，请使用 CLI。');
  const location = hasRemoteWorkspaceContext() ? currentRemoteLocation() : undefined;
  const terminal = activeAgentCommandTerminal();
  const terminalInfo = terminal ? managedRemoteTerminals.get(terminal) : undefined;
  const mountName = terminalInfo?.mount.name ?? location?.mountName;
  if (!mountName) throw new Error('当前窗口没有 SAFS 远程目标');
  if (mcpServer && mcpLifecycle.mountName === mountName) return mcpServer;
  const callbacks: any = {
    toolProfile: backendMcpToolProfile,
    listFolders: async () => (await forwardedFolders(context)).filter((x) => x.name === mountName),
    currentWorkspace: async () => {
      const current = currentRemoteLocation();
      const currentMount = activeAgentCommandTerminal()
        ? managedRemoteTerminals.get(agentCommandTerminal!)?.mount.name
        : current?.mountName ?? (agentCommandTerminal ? managedRemoteTerminals.get(agentCommandTerminal)?.mount.name : undefined);
      if (currentMount !== mountName) return null;
      const cfg = await readConfig(); const m = cfg.mounts.find((x) => x.name === mountName); if (!m) return null;
      const folder = await ensureFolder(m); const root = activeAgentCommandTerminal() && agentCommandTerminalCwd ? agentCommandTerminalCwd : currentWorkspacePath(folder);
      return { name: mountName, workspaceUri: folderUri(folder, root), workspaceRoot: root, host: m.host };
    },
    currentFile: (input: any) => activeRemoteFile(input.mountName),
    list: (input: any) => remoteList({ ...input, mountName: forwardedWindowMountName(context, mountName, input.mountName) }),
    read: (input: any) => remoteRead({ ...input, mountName: forwardedWindowMountName(context, mountName, input.mountName) }),
    edit: (input: any) => remoteEdit({ ...input, mountName: forwardedWindowMountName(context, mountName, input.mountName) }),
    write: (input: any) => remoteWrite({ ...input, mountName: forwardedWindowMountName(context, mountName, input.mountName) }),
    createFile: (input: any) => remoteCreate({ ...input, type: 'file', mountName: forwardedWindowMountName(context, mountName, input.mountName) }),
    createDir: (input: any) => remoteCreate({ ...input, type: 'directory', mountName: forwardedWindowMountName(context, mountName, input.mountName) }),
    delete: (input: any) => remoteDelete({ ...input, mountName: forwardedWindowMountName(context, mountName, input.mountName) }),
    chmod: (input: any) => remoteChmod({ ...input, mountName: forwardedWindowMountName(context, mountName, input.mountName) }),
    move: (input: any) => remoteMove({ ...input, mountName: forwardedWindowMountName(context, mountName, input.mountName) }),
    upload: async (input: any) => {
      const { folder } = await mountAndFolder(mountName);
      const root = await localTransferRoot(folder);
      const sources = await Promise.all(input.localPaths.map((p: string) => validateLocalUploadSource(root, p)));
      const session = await pool.get(folder.hostName);
      const realRoot = await session.realpath(currentWorkspacePath(folder));
      const target = await ensureRemoteTransferDirectory(session, realRoot, transferRemotePath(folder, input.remoteDirectory));
      return { completed: await visualUpload(sources.map((p) => vscode.Uri.file(p)), mountName, target, realRoot, settings().get('agentMcpTimeoutMs', 120000)), remoteDirectory: target };
    },
    download: async (input: any) => {
      const { folder } = await mountAndFolder(mountName);
      const root = await localTransferRoot(folder);
      const localPath = await validateLocalDownloadTarget(root, input.localPath);
      const session = await pool.get(folder.hostName);
      const source = await resolveDownloadSource(currentWorkspacePath(folder), input.remotePath,
        remotePath => session.statResolved(remotePath));
      const uri = vscode.Uri.parse(remoteUri(mountName, source.remotePath));
      return { completed: await visualDownload(uri, localPath, settings().get('agentMcpTimeoutMs', 120000), root), remotePath: source.remotePath, localPath };
    },
    search: (input: any) => remoteSearch({ ...input, captureForBackend: true, mountName }),
    run: (input: any) => executeRemoteCommand(context, { ...input, captureForBackend: true, mountName }),
    runTerminal: (input: any) => executeTerminalOnlyCommand({ ...input, mountName }),
    request: () => refreshSafsEntryLabel(), audit: auditMcpTool,
    activity: {
      start: (entry: any) => {
        const folder = registry.get(mountName);
        if (!folder) return undefined;
        return agentActivityStore.start({ ...entry, source: 'mcp', mountName,
          workspaceRoot: activeAgentCommandTerminal() && agentCommandTerminalCwd ? agentCommandTerminalCwd : currentWorkspacePath(folder) });
      },
      succeed: (id: string, result: unknown) => agentActivityStore.succeed(id, result),
      fail: (id: string, error: unknown) => agentActivityStore.fail(id, error)
    },
    log: (message: string) => logBackendMessage('Agent MCP', message)
  };
  mcpServer = await mcpLifecycle.ensure(mountName, async () => {
    const server = new AgentMcpServer(settings().get<number>('agentMcpPort', 0), await agentMcpToken(context), callbacks);
    await server.start();
    return server;
  });
  return mcpServer;
}

async function ensureAgentIpcRouter(
  context: vscode.ExtensionContext
): Promise<AgentIpcRouter> {
  let router = ipcRouter;
  if (!router) {
    if (!ipcRouterCreation) {
      ipcRouterCreation = (async () => {
        const router = new AgentIpcRouter(
          ipcPath('router-v2-' + platformAdapter.kind),
          await agentBackendToken(context),
          {
            log: (message) => logBackendMessage('Agent IPC Router', message),
            forwardTimeoutMs: settings().get<number>('agentBackendTimeoutMs', 0)
          }
        );
        ipcRouter = router;
        context.subscriptions.push({ dispose: () => void router.stop() });
        return router;
      })().finally(() => {
        ipcRouterCreation = undefined;
      });
    }
    router = await ipcRouterCreation;
  }
  if (!ipcRouterStart) {
    ipcRouterStart = router.start().then(() => router).finally(() => {
      ipcRouterStart = undefined;
    });
  }
  return ipcRouterStart;
}

function startAgentIpcRouterLeadership(context: vscode.ExtensionContext): void {
  if (agentIpcRouterHeartbeat) return;
  // 相同错误只记录一次，避免共享 IPC 地址不可用时反复刷屏。
  let lastLog = '';
  const logOnce = (message: string) => {
    if (lastLog === message) return;
    lastLog = message;
    bridgeOutput?.appendLine(`[Agent IPC Router] ${message}`);
  };
  const retry = () => void ensureAgentIpcRouter(context).catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    logOnce(message);
  });
  retry();
  agentIpcRouterHeartbeat = setInterval(retry, 4_000 + Math.floor(Math.random() * 1_000));
  context.subscriptions.push({
    dispose: () => {
      if (agentIpcRouterHeartbeat) clearInterval(agentIpcRouterHeartbeat);
      agentIpcRouterHeartbeat = undefined;
    }
  });
}

async function stopAgentIpcRouterLeadership(): Promise<void> {
  if (agentIpcRouterHeartbeat) clearInterval(agentIpcRouterHeartbeat);
  agentIpcRouterHeartbeat = undefined;
  await ipcRouterStart?.catch(() => undefined);
  await ipcRouter?.stop();
}

async function ensureAgentBackendServer(context: vscode.ExtensionContext): Promise<AgentBackendServer> {
  const location = hasRemoteWorkspaceContext() ? currentRemoteLocation() : undefined;
  const selectedTerminal = activeAgentCommandTerminal();
  const terminalInfo = selectedTerminal ? managedRemoteTerminals.get(selectedTerminal) : undefined;
  const boundMountName = terminalInfo?.mount.name ?? location?.mountName;
  if (!boundMountName) throw new Error('当前窗口不是 Serverless Remote 工作区');
  if (backendLifecycle.mountName === boundMountName && backend) return backend;
  backend = await backendLifecycle.ensure(boundMountName, async () =>
    createAgentBackendServer(context, boundMountName, await agentBackendToken(context)));
  backendBoundMountName = boundMountName;
  agentTrace('CLI', `CLI 已运行，IPC=${backend.socketPath}`);
  return backend;
}

async function createAgentBackendServer(
  context: vscode.ExtensionContext, boundMountName: string, token: string,
  background?: { remotePath: string; endpointKey: string }
): Promise<AgentBackendServer> {
    const backgroundPath = background?.remotePath;
    const server = new AgentBackendServer(
      token,
      {
        toolProfile: backgroundPath ? () => 'full' : windowOperationProfile,
        listFolders: async () => (await forwardedFolders(context)).filter(
          (folder) => folder.name === boundMountName
        ),
        currentWorkspace: async () => {
          if (backgroundPath) {
            const { mount, folder } = await mountAndFolder(boundMountName);
            return {
              name: mount.name, workspaceUri: folderUri(folder, backgroundPath),
              workspaceRoot: backgroundPath, host: mount.host
            };
          }
          const location = hasRemoteWorkspaceContext() ? currentRemoteLocation() : undefined;
          const terminalInfo = agentCommandTerminal
            ? managedRemoteTerminals.get(agentCommandTerminal)
            : undefined;
          const mountName = activeAgentCommandTerminal()
            ? terminalInfo?.mount.name
            : location?.mountName ?? terminalInfo?.mount.name;
          if (!mountName) return null;
          const enabled = new Set(context.globalState.get<string[]>(aiForwardMountsKey, []));
          if (!enabled.has(mountName)) return null;
          const config = await readConfig();
          const mount = config.mounts.find((candidate) => candidate.name === mountName);
          if (!mount) return null;
          const folder = await ensureFolder(mount);
          const editorWorkspacePath = currentWorkspacePath(folder);
          const workspacePath = activeAgentCommandTerminal() && agentCommandTerminalCwd
            ? agentCommandTerminalCwd
            : editorWorkspacePath;
          return {
            name: mount.name,
            workspaceUri: folderUri(folder, workspacePath),
            workspaceRoot: workspacePath,
            host: mount.host
          };
        },
        currentFile: (input) => backgroundPath ? Promise.resolve(null) : activeRemoteFile(input.mountName),
        list: async (input) => remoteList({
          ...input, mountName: forwardedWindowMountName(context, boundMountName, input.mountName)
        }),
        read: async (input) => remoteRead({
          ...input, mountName: forwardedWindowMountName(context, boundMountName, input.mountName)
        }),
        edit: async (input) => remoteEdit({
          ...input, mountName: forwardedWindowMountName(context, boundMountName, input.mountName)
        }, context),
        write: async (input) => remoteWrite({
          ...input, mountName: forwardedWindowMountName(context, boundMountName, input.mountName)
        }, context),
        createFile: async (input) => remoteCreate({
          ...input, type: 'file', mountName: forwardedWindowMountName(context, boundMountName, input.mountName)
        }),
        createDir: async (input) => remoteCreate({
          ...input, type: 'directory', mountName: forwardedWindowMountName(context, boundMountName, input.mountName)
        }),
        delete: async (input) => remoteDelete({
          ...input, mountName: forwardedWindowMountName(context, boundMountName, input.mountName)
        }, context),
        chmod: async (input) => remoteChmod({
          ...input, mountName: forwardedWindowMountName(context, boundMountName, input.mountName)
        }),
        move: async (input) => remoteMove({
          ...input, mountName: forwardedWindowMountName(context, boundMountName, input.mountName)
        }),
        upload: async (input) => {
          const mountName = forwardedWindowMountName(
            context, boundMountName, input.mountName
          );
          const { folder } = await mountAndFolder(mountName);
          const session = await pool.get(folder.hostName);
          const lexicalWorkspaceRoot = currentWorkspacePath(folder);
          const realWorkspaceRoot = await session.realpath(lexicalWorkspaceRoot);
          const lexicalTarget = transferRemotePath(folder, input.remoteDirectory);
          const relativeTarget = path.posix.relative(lexicalWorkspaceRoot, lexicalTarget);
          const requestedTarget = path.posix.resolve(realWorkspaceRoot, relativeTarget);
          const remoteDirectory = await ensureRemoteTransferDirectory(
            session, realWorkspaceRoot, requestedTarget
          );
          const localPaths = input.localPaths ?? [localPlaceholderPath(folder, lexicalWorkspaceRoot)];
          const sources = localPaths.map((localPath) => vscode.Uri.file(localPath));
          const timeoutMs = settings().get<number>('agentBackendTimeoutMs', 0);
          return {
            completed: await visualUpload(
              sources, mountName, remoteDirectory, realWorkspaceRoot, timeoutMs
            ),
            remoteDirectory
          };
        },
        download: async (input) => {
          const mountName = forwardedWindowMountName(
            context, boundMountName, input.mountName
          );
          const { folder } = await mountAndFolder(mountName);
          const workspaceRoot = currentWorkspacePath(folder);
          const session = await pool.get(folder.hostName);
          const source = await resolveDownloadSource(workspaceRoot, input.remotePath,
            remotePath => session.statResolved(remotePath));
          const localDirectory = input.localPath ?? localPlaceholderPath(folder, workspaceRoot);
          const localPath = path.join(localDirectory, source.name);
          await mkdir(localDirectory, { recursive: true });
          const uri = vscode.Uri.parse(remoteUri(mountName, source.remotePath));
          const timeoutMs = settings().get<number>('agentBackendTimeoutMs', 0);
          return {
            completed: await visualDownload(uri, localPath, timeoutMs),
            remotePath: source.remotePath,
            localPath
          };
        },
    activity: {
          start: (entry) => {
            const location = hasRemoteWorkspaceContext() ? currentRemoteLocation() : undefined;
            const folder = registry.get(boundMountName);
            const terminalInfo = agentCommandTerminal
              ? managedRemoteTerminals.get(agentCommandTerminal)
              : undefined;
            const terminalOnly = activeAgentCommandTerminal() !== undefined
              && terminalInfo?.mount.name === boundMountName;
            if ((!backgroundPath && !terminalOnly && (!location || location.mountName !== boundMountName))
              || !folder) return undefined;
            return agentActivityStore.start({
              ...entry,
              mountName: boundMountName,
              workspaceRoot: activeAgentCommandTerminal() && agentCommandTerminalCwd
                ? agentCommandTerminalCwd
                : currentWorkspacePath(folder)
            });
          },
          succeed: (id, result) => agentActivityStore.succeed(id, result),
          fail: (id, error) => agentActivityStore.fail(id, error)
        },
        search: async (input) => remoteSearch({
          ...input, captureForBackend: true, mountName: forwardedWindowMountName(context, boundMountName, input.mountName)
        }),
        run: async (input) => executeRemoteCommand(context, {
          ...input, captureForBackend: true, mountName: forwardedWindowMountName(context, boundMountName, input.mountName)
        }),
        runTerminal: async (input) => executeTerminalOnlyCommand({
          command: input.command,
          agentName: input.agentName,
          source: 'cli',
          mountName: forwardedWindowMountName(context, boundMountName, input.mountName)
        }),
        request: () => {
          refreshSafsEntryLabel();
        },
        audit: auditBackendTool,
        log: (message) => logBackendMessage('Agent CLI', message)
      },
      task => background
        ? backgroundAgentScope.run({ mountName: boundMountName, ...background }, task)
        : task()
    );
    await server.start();
    return server;
}

async function publishAgentWorkspace(context: vscode.ExtensionContext): Promise<void> {
  if (!cliEnabled()) { await publishMcpWorkspace(context); return; }
  const location = hasRemoteWorkspaceContext() ? currentRemoteLocation() : undefined;
  const terminalInfo = agentCommandTerminal
    ? managedRemoteTerminals.get(agentCommandTerminal)
    : undefined;
  const mountName = terminalInfo?.mount.name ?? location?.mountName;
  const enabled = new Set(context.globalState.get<string[]>(aiForwardMountsKey, []));
  if (mountName && enabled.has(mountName) && backendBoundMountName !== mountName) {
    await ensureAgentBackendServer(context);
  }
  if (!mountName || !enabled.has(mountName) || !backend?.running) {
    refreshSafsEntryLabel();
    if (mountName && !enabled.has(mountName)) {
      await backendLifecycle.stop();
      backend = undefined;
      backendBoundMountName = undefined;
    }
    await agentWorkspacePublisher.remove();
    const reason = !mountName ? '非远程工作区'
      : !enabled.has(mountName) ? `挂载 ${mountName} 未启用 Agent 转发`
        : !backend?.running ? 'CLI 未运行' : 'CLI IPC 不可用';
    if (lastAgentDiscoveryState !== `removed:${reason}`) {
      lastAgentDiscoveryState = `removed:${reason}`;
      agentTrace('Discovery', `未发布工作区记录：${reason}`);
    }
    return;
  }
  const config = await readConfig();
  const mount = config.mounts.find((candidate) => candidate.name === mountName);
  if (!mount) {
    refreshSafsEntryLabel();
    await agentWorkspacePublisher.remove();
    return;
  }
  const folder = await ensureFolder(mount);
  if (agentCommandTerminal && (!terminalInfo || terminalInfo.mount.name !== mount.name)) {
    const previous = agentCommandTerminal.name;
    agentCommandTerminal = undefined;
    agentCommandTerminalCwd = undefined;
    agentTerminalDirectMode = false;
    await refreshAgentCommandTerminalState();
    bridgeOutput?.info(
      `[Agent 终端转发] 工作区已切换，停止使用不匹配的终端：${previous}`
    );
  }
  const editorWorkspacePath = currentWorkspacePath(folder);
  const terminalCommandOnly = activeAgentCommandTerminal() !== undefined;
  const workspacePath = terminalCommandOnly ? agentCommandTerminalCwd! : editorWorkspacePath;
  const localRoot = localPlaceholderPath(folder, editorWorkspacePath);
  const workspaceUri = agentRouteUri(folder, workspacePath);
  await mkdir(localRoot, { recursive: true });
  const endpointId = folder.endpointKey ? createHash('sha256').update(folder.endpointKey).digest('hex') : undefined;
  const route = {
    instanceId: agentInstanceId, workspaceUri, host: mount.host, endpointId,
    mountName: mount.name, workspaceRoot: workspacePath, localRoot
  };
  const owner = !terminalCommandOnly && forwardsOnActivation()
    ? matchingCliRoute(route, discoverAgentWorkspaces(), true) : undefined;
  await writeWorkspaceId(localRoot, workspaceIdFor(owner ?? route), {
    remoteRoot: workspacePath, host: resolveMount(config, mount).hostConfig.ip,
    port: resolveMount(config, mount).hostConfig.port ?? 22,
    user: resolveMount(config, mount).hostConfig.user, terminalOnly: terminalCommandOnly
  });
  await writePlaceholderGuidance(localRoot, terminalCommandOnly);
  await agentWorkspacePublisher.publish({
    focused: vscode.window.state.focused,
    execution: 'remote',
    workspaceUri, endpointId, mountName: mount.name, workspaceRoot: workspacePath, localRoot, host: mount.host,
    hostName: config.host_aliases?.[resolveMount(config, mount).hostConfig.ip] ?? resolveMount(config, mount).hostConfig.ip,
    user: resolveMount(config, mount).hostConfig.user,
    backendSocketPath: backend.socketPath,
    backendToken: await agentBackendToken(context),
    agentInterface: 'cli',
    ...(terminalCommandOnly ? { terminalCommandOnly: true } : {})
  });
  refreshSafsEntryLabel();
  const state = `published:${mount.name}:${workspacePath}:${backend.socketPath}:${vscode.window.state.focused}:${terminalCommandOnly}`;
  if (lastAgentDiscoveryState !== state) {
    lastAgentDiscoveryState = state;
    agentTrace(
      'Discovery',
      `已发布挂载 ${mount.name}，focused=${vscode.window.state.focused}，IPC=${backend.socketPath}`
    );
  }
}

function forwardsOnActivation(): boolean {
  return cliEnabled() && settings().get('agentForwardingStart') === 'extensionActivation';
}

async function removeBackgroundAgentWorkspaces(keep = new Set<string>()): Promise<void> {
  await Promise.all([...backgroundAgentWorkspaces].map(async ([key, workspace]) => {
    if (keep.has(key)) return;
    backgroundAgentWorkspaces.delete(key);
    try {
      await workspace.publisher.stop();
    } finally {
      await workspace.server.stop();
    }
  }));
}

async function discoverBackgroundDirectories(
  context: vscode.ExtensionContext, mount: MountConfig, host: HostConfig, hostName: string,
  account: string, history: Set<string>, current: () => boolean
): Promise<void> {
  const active = () => current() && !backgroundAgentStopping && forwardsOnActivation();
  const folder = await ensureFolder(mount);
  const endpointKey = folder.endpointKey;
  if (!active() || !endpointKey || endpointKey !== sshEndpointKey(host)) return;
  const endpointId = createHash('sha256').update(endpointKey).digest('hex');
  const home = folder.defaultRemotePath ?? folder.remoteRoot;
  for (const remotePath of new Set([home, ...history])) {
    if (!active()) return;
    const key = JSON.stringify([account, remotePath]);
    if (backgroundAgentWorkspaces.has(key) || !path.posix.isAbsolute(remotePath)) continue;
    try {
      const session = await pool.get(mount.host);
      const resolved = await session.statResolved(remotePath);
      if (!active() || resolved.stat.type !== 'directory') continue;
      const instanceId = randomBytes(12).toString('hex');
      const token = randomBytes(24).toString('hex');
      const directory = await ensureAgentCwdSubdirectory(
        localRootForFolder(folder), folder.remoteRoot, remotePath
      );
      await writePlaceholderGuidance(directory, false);
      if (!active()) return;
      const server = await createAgentBackendServer(context, mount.name, token, { remotePath, endpointKey });
      if (!active()) { await server.stop(); return; }
      const publisher = new AgentWorkspacePublisher(instanceId);
      const workspaceUri = agentRouteUri(folder, remotePath);
      const localRoot = localPlaceholderPath(folder, remotePath);
      const renew = () => publisher.publish({
        focused: false, background: true, execution: 'remote', workspaceUri, endpointId,
        mountName: mount.name, workspaceRoot: remotePath, localRoot, host: mount.host,
        hostName, user: host.user, backendSocketPath: server.socketPath,
        backendToken: token, agentInterface: 'cli'
      });
      backgroundAgentWorkspaces.set(key, { account, remotePath, home: remotePath === home, renew, publisher, server });
      await renew();
      if (active() && !await findWorkspaceId(localRoot)) {
        await writeWorkspaceId(localRoot, workspaceIdFor({ instanceId, workspaceUri, host: mount.host }), {
          remoteRoot: remotePath, host: host.ip, port: host.port ?? 22, user: host.user, terminalOnly: false
        });
      }
    } catch (error) {
      if (active() && !isMissingRemoteError(error)) logAsyncFailure('Agent 历史目录转发失败', error);
    }
  }
}

async function renewBackgroundWorkspaces(): Promise<void> {
  await Promise.all([...backgroundAgentWorkspaces.values()].map(workspace =>
    workspace.renew().catch(error => logAsyncFailure('更新 Agent 工作区记录失败', error))
  ));
}

function refreshBackgroundAgentWorkspaces(context: vscode.ExtensionContext): Promise<void> {
  if (backgroundAgentRefresh) return backgroundAgentRefresh;
  backgroundAgentRefresh = backgroundAgentConnection.run(true, async () => {
    if (backgroundAgentStopping || !forwardsOnActivation()) {
      accountDiscoveryTasks.retain(new Set());
      await removeBackgroundAgentWorkspaces();
      return;
    }
    startAgentIpcRouterLeadership(context);
    const router = await ensureAgentIpcRouter(context);
    if (!router.leader) return;
    const config = await readConfig().catch(async error => {
      // An incomplete config save must not expire previously published routes.
      // Operations still validate the current configuration in mountAndFolder.
      await renewBackgroundWorkspaces();
      throw error;
    });
    const history = await getDirectoryHistory(context);
    if (backgroundAgentStopping || !forwardsOnActivation()) return;
    const accounts = new Map<string, Set<string>>();
    const scans = new Set<string>();
    for (const mount of config.mounts) {
      const host = resolveMount(config, mount).hostConfig;
      if (!host.user.trim()) continue;
      const hostName = config.host_aliases?.[host.ip] ?? host.ip;
      const account = JSON.stringify([mount.name, sshEndpointKey(host), hostName]);
      const paths = new Set(history[mount.name] ?? []);
      accounts.set(account, paths);
      const scan = JSON.stringify([account, [...paths].sort()]);
      scans.add(scan);
      accountDiscoveryTasks.start(scan, current =>
        discoverBackgroundDirectories(context, mount, host, hostName, account, paths, current),
        error => logAsyncFailure('Agent 账号转发失败', error));
    }
    accountDiscoveryTasks.retain(scans);
    const keep = new Set<string>();
    for (const [key, workspace] of backgroundAgentWorkspaces) {
      const paths = accounts.get(workspace.account);
      if (paths && (workspace.home || paths.has(workspace.remotePath))) keep.add(key);
    }
    await removeBackgroundAgentWorkspaces(keep);
    await renewBackgroundWorkspaces();
  }).finally(() => { backgroundAgentRefresh = undefined; });
  return backgroundAgentRefresh;
}

function startAgentWorkspacePublishing(context: vscode.ExtensionContext): void {
  if (agentWorkspaceHeartbeat) clearInterval(agentWorkspaceHeartbeat);
  const refresh = () => void (cliEnabled() ? publishAgentWorkspace(context) : publishMcpWorkspace(context)).catch((error) => {
    bridgeOutput?.appendLine(`[Agent discovery] ${error instanceof Error ? error.message : String(error)}`);
  }).finally(() => refreshAgentCommandTerminalState()).catch((error) =>
    logAsyncFailure('刷新 Agent 转发状态失败', error));
  refresh();
  agentWorkspaceHeartbeat = setInterval(refresh, 10_000);
  const refreshBackground = () => void refreshBackgroundAgentWorkspaces(context)
    .catch(error => logAsyncFailure('自动启动 Agent 转发失败', error));
  refreshBackground();
  const backgroundTimer = setInterval(refreshBackground, 10_000);
  // 转发状态与聚焦窗口变化（本窗口或其他窗口启用/关闭/发布/聚焦切换）时刷新
  // 树视图，让“转发中/已启用”状态保持最新。
  const forwardingRefresh = () => {
    const workspaces = discoverAgentWorkspaces().filter((workspace) =>
      !workspace.agentInterface || workspace.agentInterface === agentInterface()
    );
    const active = new Set(workspaces.map((workspace) => workspace.mountName));
    const focusedMount = workspaces.find((workspace) => workspace.focused)?.mountName ?? '';
    const signature = `${focusedMount}|${[...active].sort().join(',')}`;
    if (signature !== lastForwardingSignature) {
      lastForwardingSignature = signature;
      refreshTree();
    }
  };
  forwardingRefresh();
  const forwardingTimer = setInterval(forwardingRefresh, 10_000);
  context.subscriptions.push(
    vscode.window.onDidChangeWindowState((state) => {
      if (!state.focused) refreshSafsEntryLabel();
      refresh();
      if (state.focused) forwardingRefresh();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(refresh),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('safs.agentForwardingStart')) refreshBackground();
    }),
    {
      dispose: () => {
        if (agentWorkspaceHeartbeat) clearInterval(agentWorkspaceHeartbeat);
        agentWorkspaceHeartbeat = undefined;
        clearInterval(forwardingTimer);
        clearInterval(backgroundTimer);
      }
    },
    {
      dispose: () => {
        if (agentWorkspaceHeartbeat) clearInterval(agentWorkspaceHeartbeat);
        agentWorkspaceHeartbeat = undefined;
        void agentWorkspacePublisher.stop().catch((error) =>
          logAsyncFailure('Agent discovery 清理失败', error)
        );
      }
    }
  );
}

async function probeInstalledCliVersion(executable: string, nodeBin?: string): Promise<string | undefined> {
  try {
    const result = await executeCaptured(
      { command: executable, args: ['--version'],
        env: nodeBin ? { PATH: [nodeBin, process.env.PATH].filter(Boolean).join(path.delimiter) } : undefined
      }, AbortSignal.timeout(5_000), 4096
    );
    if (result.exitCode !== 0) return undefined;
    return parseNodeCliVersion(`${result.stdout}\n${result.stderr}`);
  } catch {
    return undefined;
  }
}

async function ensureGlobalCliVersion(
  context: vscode.ExtensionContext, executable: string,
  cliPlatform: NodeJS.Platform, agentHome: string
): Promise<string | undefined> {
  const extensionVersion = String(context.extension.packageJSON?.version ?? '');
  if (!extensionVersion) throw new Error('无法读取当前 SAFS 插件版本');
  const checkKey = `node\0${cliPlatform}\0${executable}\0${extensionVersion}`;
  const existing = cliVersionChecks.get(checkKey);
  if (existing) return existing;
  const check = (async () => {
    const nodeBin = await resolveNodeRuntime(agentHome, cliPlatform, process.env.NVM_DIR, command =>
      executeCaptured({ command, args: ['--version'] }, AbortSignal.timeout(5_000), 4096)
    );
    const fileExists = await access(executable).then(() => true, () => false);
    const installedVersion = fileExists
      ? await probeInstalledCliVersion(executable, nodeBin)
      : undefined;
    const bundledSource = path.join(context.extensionPath, 'dist', 'safs-cli.js');
    const matchesBundle = await nodeCliMatchesBundle(executable, cliPlatform, bundledSource);
    if (installedVersion !== extensionVersion || !matchesBundle) {
      bridgeOutput?.warn(
        `[Agent CLI] 正在安装打包的 Node.js CLI；installed=${installedVersion ?? '<unknown>'}；` +
        `extension=${extensionVersion}；platform=${cliPlatform}`
      );
      await installNodeCli(agentHome, cliPlatform, extensionVersion, bundledSource);
      const refreshedVersion = await probeInstalledCliVersion(executable, nodeBin);
      if (refreshedVersion !== extensionVersion) {
        throw new Error(
          `SAFS CLI 更新后版本仍不一致：期望 ${extensionVersion}，实际 ${
            refreshedVersion ?? '无法识别'
          }`
        );
      }
      bridgeOutput?.info(`[Agent CLI] 已更新到插件版本 ${extensionVersion}：${executable}`);
    } else {
      bridgeOutput?.debug(`[Agent CLI] 版本检查通过：${installedVersion}；${executable}`);
    }
    await context.globalState.update(cliInstallKey, {
      platform: cliPlatform, installPath: executable, version: extensionVersion,
      home: agentHome
    });
    cliSetupError = undefined;
    return nodeBin;
  })().catch((error) => {
    cliSetupError = redactSensitiveText(error instanceof Error ? error.message : String(error));
    throw error;
  }).finally(() => {
    cliVersionChecks.delete(checkKey);
  });
  cliVersionChecks.set(checkKey, check);
  return check;
}

async function installGlobalCli(
  context: vscode.ExtensionContext, routerSocketPath: string, routerToken: string
): Promise<string> {
  const agentHome = os.homedir();
  const cliPlatform = process.platform;
  const executable = globalNodeCli(agentHome, cliPlatform);
  // 核对版本与打包内容，将旧版原生二进制迁移为 Node.js CLI。
  const nodeBin = await ensureGlobalCliVersion(
    context, executable, cliPlatform, agentHome
  );
  await configureGlobalCliConnection(context, executable, routerSocketPath, routerToken, nodeBin);
  return executable;
}

async function configureGlobalCliConnection(
  context: vscode.ExtensionContext, executable: string, routerSocketPath: string, routerToken: string,
  nodeBin?: string
): Promise<void> {
  const agentHome = os.homedir();
  const cliPlatform = process.platform;
  const forwardingTimeoutMs = settings().get<number>('agentBackendTimeoutMs', 0);
  const cliTimeoutMs = forwardingTimeoutMs > 0 ? forwardingTimeoutMs + 5_000 : 0;
  await writeCliConnectionFile(
    nodeCliConnectionPath(executable), routerSocketPath, routerToken, cliTimeoutMs
  );
  const binDirectory = path.dirname(executable);
  if (cliPlatform === 'win32') {
    const result = await executeCaptured(windowsUserPathUpdatePlan(binDirectory));
    if (result.exitCode !== 0) throw new Error('无法更新用户级 PATH：' + result.stderr.trim());
  } else {
    await ensureUnixCliPath(agentHome);
  }
  const current = process.env.PATH?.split(path.delimiter) ?? [];
  if (!current.includes(binDirectory)) {
    process.env.PATH = `${binDirectory}${path.delimiter}${process.env.PATH ?? ''}`;
  }
  context.environmentVariableCollection.prepend('PATH', [binDirectory, nodeBin, ''].filter(value => value !== undefined).join(path.delimiter));
}

async function uninstallGlobalCli(context: vscode.ExtensionContext): Promise<string> {
  return uninstallPreparedCli(
    () => context.globalState.update(cliAutoPrepareDisabledKey, true),
    () => cliPreparation.invalidate(),
    () => removeGlobalCli(context)
  );
}

async function removeGlobalCli(context: vscode.ExtensionContext): Promise<string> {
  const agentHome = os.homedir();
  const cliPlatform = process.platform;
  const executable = globalNodeCli(agentHome, cliPlatform);
  const binDirectory = path.dirname(executable);
  let pathError: Error | undefined;
  if (cliPlatform === 'win32') {
    const result = await executeCaptured(windowsUserPathRemovePlan(binDirectory));
    if (result.exitCode !== 0) {
      pathError = new Error('无法从用户级 PATH 移除 SAFS CLI：' + result.stderr.trim());
    }
  }
  await removeNodeCli(agentHome, cliPlatform);
  context.environmentVariableCollection.delete('PATH');
  const samePath = (entry: string) => process.platform === 'win32'
    ? entry.toLocaleLowerCase() === binDirectory.toLocaleLowerCase()
    : entry === binDirectory;
  process.env.PATH = (process.env.PATH?.split(path.delimiter) ?? [])
    .filter((entry) => !samePath(entry)).join(path.delimiter);
  cliVersionChecks.clear();
  await context.globalState.update(cliInstallKey, undefined);
  if (pathError) throw pathError;
  return executable;
}

async function installGlobalCliSkill(context: vscode.ExtensionContext, target: NodeCliSkillTarget = 'agents'): Promise<void> {
  const source = path.join(context.extensionPath, 'skills');
  try {
    const destination = await installGlobalNodeCliSkill(os.homedir(), target, source);
    bridgeOutput?.info(`[Agent CLI] 已将 ${target} 的 SAFS Agent Skill 安装到：${destination}`);
  } catch (error) {
    throw new Error(`SAFS Agent Skill 安装失败（${target}）：${error instanceof Error ? error.message : String(error)}`);
  }
}

function configureAgentInterface(
  context: vscode.ExtensionContext, force = false, interactive = false
): Promise<{ cliExecutable?: string }> {
  if (!cliEnabled()) return ensureAgentMcpRouter(context).then(() => ({}));
  return cliPreparation.get(async () => {
    await context.globalState.update(cliAutoPrepareDisabledKey, false);
    return performAgentInterfacePreparation(context, interactive);
  }, force);
}

async function installAgentForwardingIntegration(context: vscode.ExtensionContext): Promise<void> {
  if (cliEnabled()) { await configureAgentInterface(context, true); return; }
  const agentName = await vscode.window.showInputBox({ title: '安装 SAFS MCP', prompt: '输入 Agent 名称' });
  if (!agentName?.trim()) return;
  const router = await ensureAgentMcpRouter(context);
  const url = agentTaggedMcpUrl(router.url, agentName.trim());
  await vscode.env.clipboard.writeText(streamableHttpMcpInstallPrompt(url));
  const previousNames = recordedMcpAgentNames(context.globalState.get<unknown>(mcpInstalledAgentsKey));
  await context.globalState.update(mcpInstalledAgentsKey, addRecordedMcpAgentName(previousNames, agentName));
  await context.globalState.update(mcpInstallKey, { interface: 'mcp', agentName: agentName.trim(), installedAt: new Date().toISOString() });
  void notificationWindow.showInformationMessage('SAFS MCP 配置提示已复制。');
}

async function copyMcpUninstallPromptAndNotify(context: vscode.ExtensionContext): Promise<void> {
  return mcpUninstallPrompts.run('mcpUninstallPrompt', async () => {
    await vscode.env.clipboard.writeText(streamableHttpMcpUninstallPrompt());
    const names = recordedMcpAgentNames(context.globalState.get<unknown>(mcpInstalledAgentsKey));
    const done = await notificationWindow.showInformationMessage('SAFS MCP 卸载提示已复制。',
      { modal: true, detail: names.length ? `请在这些 Agent 中执行：${names.join('、')}` : '请在使用过 SAFS MCP 的 Agent 中执行。' }, '已全部卸载');
    if (done) await context.globalState.update(mcpInstalledAgentsKey, []);
  });
}

async function performAgentInterfacePreparation(
  context: vscode.ExtensionContext, interactive: boolean
): Promise<{ cliExecutable?: string }> {
  const router = await ensureAgentIpcRouter(context);
  let executable: string;
  try {
    executable = await installGlobalCli(context, router.socketPath, await agentBackendToken(context));
    await installGlobalCliSkill(context);
    await updateInstalledNodeCliSkills(os.homedir(), async (target) => {
      if (target !== 'agents') await installGlobalCliSkill(context, target);
    });
  } catch (error) {
    const detail = redactSensitiveText(error instanceof Error ? error.message : String(error));
    cliSetupError = detail;
    if (error instanceof NodeRuntimeUnavailableError) {
      await context.globalState.update(cliNodeInstallSkippedKey, true);
      bridgeOutput?.appendLine(`[Agent CLI] 未检测到 Node.js，跳过 CLI 转发准备：${detail}`);
    }
    if (!interactive) throw error;
    const missingNode = error instanceof NodeRuntimeUnavailableError;
    bridgeOutput?.error(`[Agent CLI] ${detail}`);
    handleNotification(notificationWindow.showErrorMessage(
      missingNode ? 'SAFS CLI 需要 Node.js 18 或以上版本' : 'SAFS CLI 安装或更新失败',
      ...(missingNode ? ['安装 Node.js', '跳过'] : [viewSafsLogAction])
    ), async action => {
      if (action === '安装 Node.js') {
        await vscode.env.openExternal(vscode.Uri.parse('https://nodejs.org/zh-cn'));
        void notificationWindow.showInformationMessage('安装后，请完全退出所有 VS Code 窗口再打开。');
      } else if (action === viewSafsLogAction) bridgeOutput?.show(true);
    }, error => logAsyncFailure('安装提示操作失败', error));
    throw error;
  }
  await context.globalState.update(cliNodeInstallSkippedKey, false);
  cliSetupError = undefined;
  bridgeOutput?.appendLine(`[Agent CLI] 已安装用户级 safs 命令；接口=${agentInterface()}。`);
  return { cliExecutable: executable };
}

async function withCancellablePreparation<T>(
  options: vscode.ProgressOptions, action: (token: vscode.CancellationToken) => Promise<T>
): Promise<T | undefined> {
  const parent = credentialCancellation.getStore();
  return notificationWindow.withProgress(options, async (_progress, token) => {
    const source = new vscode.CancellationTokenSource();
    const listeners = [token.onCancellationRequested(() => source.cancel())];
    if (parent) listeners.push(parent.onCancellationRequested(() => source.cancel()));
    if (token.isCancellationRequested || parent?.isCancellationRequested) source.cancel();
    try {
      return await credentialCancellation.run(source.token, () => untilCancelled(source.token, () => action(source.token)));
    } finally { listeners.forEach(listener => listener.dispose()); source.dispose(); }
  });
}

async function updateAiForwardEnabled(
  mount: MountConfig, enabledValue: boolean
): Promise<void> {
  let cliExecutable: string | undefined;
  let changed = false;
  let shouldInstallIntegration = false;
  bridgeOutput?.info(
    `[Agent 转发] ${enabledValue ? '启用' : '关闭'} ${mount.name}`
  );
  const completed = await withCancellablePreparation({
    location: vscode.ProgressLocation.Notification,
    title: enabledValue
      ? 'SAFS：正在准备 Agent 转发'
      : 'SAFS：正在关闭 Agent 转发'
  }, async (token) => {
    const enabled = new Set(vscodeContext.globalState.get<string[]>(aiForwardMountsKey, []));
    if (enabled.has(mount.name) === enabledValue) {
      agentTrace('Preference', `挂载 ${mount.name} Agent 转发状态未变化，忽略重复操作`);
      return;
    }
    changed = true;
    shouldInstallIntegration = enabledValue;
    // Complete CLI preparation before persisting the enabled flag so failures
    // leave this mount available for retry. Preparation is shared and cached
    // within this extension host.
    cliExecutable = await saveForwardingPreference(enabled, mount.name, enabledValue, async () => {
      if (cliEnabled()) {
        return (await cancellableStep(token, () => configureAgentInterface(vscodeContext))).cliExecutable;
      }
      await cancellableStep(token, () => ensureAgentMcpRouter(vscodeContext));
      return undefined;
    }, (mounts) => cancellableStep(token, () => vscodeContext.globalState.update(aiForwardMountsKey, mounts)));
    agentTrace(
      'Preference',
      `挂载 ${mount.name} Agent 转发标记已设为${enabledValue ? '启用' : '关闭'}`
    );
    const current = currentRemoteLocation();
    const terminalInfo = agentCommandTerminal
      ? managedRemoteTerminals.get(agentCommandTerminal)
      : undefined;
    const activeMountName = current?.mountName ?? terminalInfo?.mount.name;
    if (!enabledValue && activeMountName === mount.name) {
      agentTrace('Preference', `当前窗口绑定 ${mount.name}，正在停止 Agent 服务并移除发现记录`);
      await cancellableStep(token, () => backendLifecycle.stop());
      await cancellableStep(token, () => mcpLifecycle.stop());
      backend = undefined;
      mcpServer = undefined;
      backendBoundMountName = undefined;
      await cancellableStep(token, () => agentWorkspacePublisher.remove());
    }
    if (enabledValue && cliEnabled()) {
      await cancellableStep(token, () => prepareAgentCwd(mount));
      agentTrace('Preference', '先启动共享 IPC 路由，再启动当前窗口服务');
      startAgentIpcRouterLeadership(vscodeContext);
      await cancellableStep(token, () => ensureAgentIpcRouter(vscodeContext));
      if (activeMountName === mount.name) {
        await cancellableStep(token, () => ensureAgentBackendServer(vscodeContext));
        await cancellableStep(token, () => publishAgentWorkspace(vscodeContext));
      }
    } else if (enabledValue && activeMountName === mount.name) {
      await cancellableStep(token, () => prepareAgentCwd(mount));
      await cancellableStep(token, () => ensureAgentMcpRouter(vscodeContext));
      await cancellableStep(token, () => ensureAgentMcpServer(vscodeContext));
      await cancellableStep(token, () => publishMcpWorkspace(vscodeContext));
    } else if (!enabledValue && enabled.size === 0) {
      agentTrace('Preference', '已无启用挂载，停止固定路由；Agent 配置由用户手动管理');
      await cancellableStep(token, () => stopAgentIpcRouterLeadership());
      await cancellableStep(token, () => mcpRouter?.stop());
    }
    return true;
  });
  if (!completed) return;
  if (!changed) return;
  if (enabledValue) {
    if (!shouldInstallIntegration) {
      agentTrace('Preference', '已有其他挂载启用，跳过重复 Agent 集成安装');
      return;
    }
    if (cliExecutable) {
      bridgeOutput?.info(`[Agent CLI] 安装完成：${cliExecutable}`);
    }

    return;
  }
  const enabled = new Set(vscodeContext.globalState.get<string[]>(aiForwardMountsKey, []));
  bridgeOutput?.info(
    `[Agent 转发] 已关闭 ${mount.name}；剩余=${[...enabled].join(',') || '<empty>'}`
  );
  await refreshAgentCommandTerminalState();
}

async function setAiForwardEnabled(mount: MountConfig, enabledValue: boolean): Promise<void> {
  const operation = aiForwardUpdate.catch(() => undefined).then(
    () => updateAiForwardEnabled(mount, enabledValue)
  );
  aiForwardUpdate = operation;
  try { await operation; }
  catch (error) {
    if (!(error instanceof NodeRuntimeUnavailableError)) throw error;
    bridgeOutput?.appendLine(`[Agent 转发] ${mount.name} 缺少 Node.js，静默跳过 CLI 转发，保留远程连接。`);
  }
  finally { await refreshAgentCommandTerminalState(); }
}

async function restartAgentForwarding(mount: MountConfig): Promise<void> {
  if (forwardingRecoveryError?.mountName === mount.name) forwardingRecoveryError = undefined;
  const completed = await withCancellablePreparation({
    location: vscode.ProgressLocation.Notification,
    title: 'SAFS：正在重启 Agent 转发'
  }, async (token) => {
    const enabled = new Set(vscodeContext.globalState.get<string[]>(aiForwardMountsKey, []));
    if (!enabled.has(mount.name)) await cancellableStep(token, () => setAiForwardEnabled(mount, true));
    await cancellableStep(token, () => configureAgentInterface(vscodeContext, true));
    startAgentIpcRouterLeadership(vscodeContext);
    await cancellableStep(token, () => ensureAgentIpcRouter(vscodeContext));

    const location = currentRemoteLocation();
    const terminal = activeAgentCommandTerminal();
    const terminalInfo = terminal ? managedRemoteTerminals.get(terminal) : undefined;
    const activeMountName = location?.mountName ?? terminalInfo?.mount.name;
    if (activeMountName === mount.name) {
      await cancellableStep(token, () => agentWorkspacePublisher.remove());
      await cancellableStep(token, () => backendLifecycle.stop());
      backend = undefined;
      backendBoundMountName = undefined;
      await cancellableStep(token, () => ensureFolder(mount));
      await cancellableStep(token, () => ensureAgentBackendServer(vscodeContext));
      await cancellableStep(token, () => publishAgentWorkspace(vscodeContext));
    }
    return true;
  });
  if (!completed) return;
  await refreshAgentCommandTerminalState();
  refreshTree();
}

async function prepareAgentCwd(mount: MountConfig): Promise<void> {
  try {
    const folder = await ensureFolder(mount);
    agentTrace('CWD', `Agent cwd 已可用：${vscode.Uri.parse(folderUri(folder)).fsPath}`);
  } catch (error) {
    if (isUiCancellation(error) || credentialCancellation.getStore()?.isCancellationRequested) return;
    const detail = error instanceof Error ? error.message : String(error);
    bridgeOutput?.appendLine(`[Agent CWD] 无法为 ${mount.name} 创建本机占位目录：${detail}`);
    void notificationWindow.showWarningMessage(
      'SAFS：Agent 工作目录准备失败。', viewSafsLogAction
    ).then((selected) => {
      if (selected === viewSafsLogAction) bridgeOutput?.show(true);
    });
  }
}

// ---- Guard / Error Handling (aligned with main) ----

async function guard(action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isUiCancellation(error)) return;
    logAsyncFailure('命令失败', error);
    if (error instanceof AgentDiscoveryError) {
      void notificationWindow.showErrorMessage('SAFS：' + message);
      return;
    }
    if (error instanceof ConfigActionRequiredError) {
      handleNotification(notificationWindow.showErrorMessage(
        error.actions.includes(addHostAccountAction)
          ? 'SAFS：尚未配置远程目录。'
          : 'SAFS：配置无法读取，请打开配置检查。',
        ...error.actions
      ), async selected => {
        if (selected === openConfigAction) {
          // 有主机名时定位到账号记录；密码通过“修改登录凭据”管理。
          await vscode.commands.executeCommand(
            `${commandPrefix}.openConfig`,
            error.hostName ? { kind: 'entry', name: error.hostName } satisfies ConfigFocus : undefined
          );
        } else if (selected === addHostAccountAction) {
          await vscode.commands.executeCommand(`${commandPrefix}.addHostAccount`);
        }
      }, error => logAsyncFailure('错误提示操作失败', error));
      return;
    }
    if (error instanceof LocalGitAuthenticationError) {
      handleNotification(notificationWindow.showErrorMessage(
        error.userMessage, viewSafsLogAction
      ), selected => { if (selected === viewSafsLogAction) bridgeOutput?.show(true); }, error => logAsyncFailure('打开日志失败', error));
      return;
    }
    const missingCommand = missingExecutableName(error);
    if (missingCommand) {
      bridgeOutput?.appendLine(`[缺少依赖] ${message}`);
      handleNotification(notificationWindow.showErrorMessage(
        'SAFS：缺少必要的 SSH 客户端命令。', viewSafsLogAction
      ), selected => { if (selected === viewSafsLogAction) bridgeOutput?.show(true); }, error => logAsyncFailure('打开日志失败', error));
      return;
    }
    output.appendLine(`[错误] ${message}`);
    const permissionDenied = (error as NodeJS.ErrnoException | null)?.code === 'EACCES'
      || (error as NodeJS.ErrnoException | null)?.code === 'EPERM'
      || /permission denied|权限不足|拒绝访问/i.test(message);
    if (permissionDenied && hasRemoteWorkspaceContext()) {
      handleNotification(notificationWindow.showErrorMessage(
        'SAFS：没有权限访问该远程目录。', '关闭远程工作区'
      ), () => vscode.commands.executeCommand('workbench.action.closeFolder'), error => logAsyncFailure('关闭工作区失败', error));
      return;
    }
    const summary = /All configured authentication methods failed/i.test(message)
      ? 'SAFS：SSH 认证失败，请检查登录凭据。'
      : /Unable to start subsystem/i.test(message)
        ? 'SAFS：服务器未提供 SFTP 子系统。'
        : /packet length|exchange encryption keys|wrong packet|bad packet/i.test(message)
          ? 'SAFS：SSH 握手失败，自动重试仍未恢复。'
          : 'SAFS：操作失败，完整原因已写入日志。';
    handleNotification(notificationWindow.showErrorMessage(summary, viewSafsLogAction),
      selected => { if (selected === viewSafsLogAction) bridgeOutput?.show(true); },
      error => logAsyncFailure('打开日志失败', error));
  }
}


export async function activate(context: vscode.ExtensionContext): Promise<void> {
  void pruneLocalMutationBackups(context.globalStorageUri.fsPath).catch(
    error => logAsyncFailure('清理过期本地备份失败', error)
  );
  vscodeContext = context;
  const passwordMigration = new SshPasswordMigration({
    storage: context.secrets,
    promptMasterPassword: (account, attempt) => input({
      title: '迁移 ≤2.1.7 SSH 密码',
      prompt: `输入旧版主口令：${account}（${attempt}/3）；迁移完成后将删除主口令`,
      password: true, validateInput: required('旧版主口令')
    })
  });
  setConfigReadPatch(file => passwordMigration.run(file));
  context.subscriptions.push({ dispose: () => setConfigReadPatch(undefined) });
  selectedAgentInterface = normalizeAgentInterface(settings().get<unknown>('agentInterface', 'cli'));
  registerConfigDiagnostics(context, configPath);
  output = vscode.window.createOutputChannel('SAFS');
  bridgeOutput = vscode.window.createOutputChannel('SAFS Log', { log: true });
  const previousVersion = context.globalState.get<string>('patches.previousVersion');
  if (needsPasswordMigration(previousVersion) || !context.globalState.get<boolean>('patches.sshPasswords217')) {
    try {
      await passwordMigration.run(configPath());
      await context.globalState.update('patches.sshPasswords217', true);
    } catch (error) {
      bridgeOutput.error(`旧版 SSH 密码迁移未完成，保留原配置并在下次读取时重试：${error}`);
    }
  }
  if (!context.globalState.get<boolean>('patches.sessionCwd215') && needsSessionMigration(previousVersion)) {
    try {
      await migrateSessionCwds(context.globalStorageUri.fsPath);
      await context.globalState.update('patches.sessionCwd215', true);
    } catch (error) {
      bridgeOutput.error(`会话路径迁移失败，下次启动重试：${error}`);
      await context.globalState.update('patches.previousVersion', previousVersion);
    }
  }
  if (context.globalState.get<boolean>('patches.sessionCwd215') || !needsSessionMigration(previousVersion)) {
    await context.globalState.update('patches.previousVersion', String(context.extension.packageJSON.version));
  }
  // 旧配置名 → 当前配置名：改名后已保存的 safs:// 窗口/标签页仍然能打开。
  for (const [from, to] of Object.entries(
    context.globalState.get<Record<string, string>>(mountRenamesKey, {})
  )) {
    mountRenames.set(from, to);
  }
  setMountAliasResolver((mountName) => resolveMountAlias(mountName, lastReadConfig, mountRenames));
  // 先归一化配置名（含历史命名迁移与别名登记），再把已打开窗口的 safs:// 工作区
  // URI 换成当前名字——左下角远程指示器显示的就是这个 authority。
  await guard(() => normalizeHierarchicalConfigNames(context));
  await guard(registerMountAliases);
  await guard(refreshRemoteWorkspaceNames);

  agentActivityStore = new AgentActivityStore(
    context.workspaceState, platformStateKey('agentActivity')
  );
  await agentActivityStore.initialize();
  const snapshotDocuments = new Map<string, string>();
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider('safs-snapshot', {
      provideTextDocumentContent: uri => snapshotDocuments.get(uri.toString()) ?? ''
    }),
    vscode.workspace.onDidCloseTextDocument(document => { snapshotDocuments.delete(document.uri.toString()); })
  );
  agentActivityView = new AgentActivityViewProvider(agentActivityStore, {
    snapshotAction: async (event, action) => {
      const { folder } = await mountAndFolder(event.mountName);
      const root = currentWorkspacePath(folder);
      if (root !== event.workspaceRoot || !event.snapshotId) {
        throw new Error('请切换回快照所属工作区后重试。');
      }
      if (action === 'restore') {
        const confirmed = await notificationWindow.showWarningMessage(
          '还原快照会覆盖相关路径上的当前更改。', { modal: true }, '还原更改'
        );
        if (confirmed !== '还原更改') return;
        await runSnapshotCommand(context, event.mountName, root, remoteSnapshotRestoreCommand(root, event.snapshotId));
        return;
      }
      const textPair = await runSnapshotCommand(context, event.mountName, root, remoteSnapshotTextPairCommand(root, event.snapshotId));
      const pair = JSON.parse(textPair.stdout) as { path: string; before: string; current: string } | null;
      if (pair && pair.before !== pair.current) {
        const key = randomBytes(16).toString('hex');
        const before = vscode.Uri.from({ scheme: 'safs-snapshot', authority: key, path: '/' + pair.path, query: 'before' });
        const current = before.with({ query: 'current' });
        snapshotDocuments.set(before.toString(), pair.before);
        snapshotDocuments.set(current.toString(), pair.current);
        try {
          await vscode.commands.executeCommand('vscode.diff', before, current, pair.path + '（操作前快照 ↔ 当前文件）');
        } catch (error) {
          snapshotDocuments.delete(before.toString());
          snapshotDocuments.delete(current.toString());
          throw error;
        }
        return;
      }
      const result = await runSnapshotCommand(context, event.mountName, root, remoteSnapshotDiffCommand(root, event.snapshotId));
      if (!result.stdout) {
        void notificationWindow.showInformationMessage('无文本差异');
        return;
      }
      const document = await vscode.workspace.openTextDocument({ language: 'diff', content: result.stdout });
      await vscode.window.showTextDocument(document, { preview: true });
    },
    terminalTarget: activityForwardingState,
    initialTerminalTarget: activityForwardingPreview,
    openTerminalDirectory: () => guard(openAgentTerminalDirectory),
    recoverForwarding: recoverActivityForwarding,
    setWorkspaceMode: (mode) => guard(() => setWorkspaceAgentMode(mode)),
    switchWorkspace: async () => {
      if (agentCommandTerminalState().mode === 'terminal') {
        await guard(openAgentTerminalDirectory);
      } else {
        await vscode.commands.executeCommand<void>(`${commandPrefix}.switchRemoteDirectory`);
      }
    }
  });
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((event) => {
    if (!event.affectsConfiguration('safs.agentInterface')) return;
    const next = normalizeAgentInterface(settings().get<unknown>('agentInterface', 'cli'));
    if (next === selectedAgentInterface) return;
    const previous = selectedAgentInterface;
    selectedAgentInterface = next;
    void guard(async () => {
      if (next === 'cli') {
        await configureAgentInterface(context, true);
        await mcpLifecycle.stop();
        mcpServer = undefined;
        await mcpRouter?.stop();
        if (shouldCopyMcpUninstallPrompt(previous, next, vscode.window.state.focused)) await copyMcpUninstallPromptAndNotify(context);
      } else {
        await backendLifecycle.stop();
        backend = undefined;
        backendBoundMountName = undefined;
        await stopAgentIpcRouterLeadership();
        await ensureAgentMcpRouter(context);
        if (vscode.window.state.focused) await installAgentForwardingIntegration(context);
      }
      await agentWorkspacePublisher.remove();
      const current = currentRemoteLocation();
      const config = current ? await readConfig() : undefined;
      const mount = config?.mounts.find((item) => item.name === current?.mountName);
      if (mount && context.globalState.get<string[]>(aiForwardMountsKey, []).includes(mount.name)) {
        await prepareAgentCwd(mount);
        if (next === 'mcp') { await ensureAgentMcpServer(context); await publishMcpWorkspace(context); }
        else { await ensureAgentBackendServer(context); await publishAgentWorkspace(context); }
      }
      await refreshAgentCommandTerminalState();
    });
  }));
  context.subscriptions.push(output, bridgeOutput, agentActivityView);
  await recoverTerminalDiagnostics(context);
  // 常驻 SFTP 入口。
  safsStatusBar = vscode.window.createStatusBarItem(
    'safs.status', vscode.StatusBarAlignment.Left, 9_999
  );
  refreshSafsEntryLabel();
  context.subscriptions.push(safsStatusBar);
  syncCoordinator = new SyncCoordinator(
    vscode.Uri.joinPath(context.globalStorageUri, 'sync-coordination').fsPath
  );
  context.subscriptions.push({ dispose: () => void syncCoordinator?.dispose() });
  const logCleanup = setInterval(() => {
    output.clear();
    bridgeOutput?.clear();
  }, logClearIntervalMs);
  context.subscriptions.push({ dispose: () => clearInterval(logCleanup) });
  agentTrace('Activate', `扩展激活，workspace=${
    vscode.workspace.workspaceFolders?.map((folder) => folder.uri.toString()).join(', ') || '<none>'
  }`);

  setSshCredentialRetry(async (host, _error, attempt, retry) => {
    if (backgroundAgentConnection.getStore()) return undefined;
    const key = hostPasswordKey(host);
    await context.secrets.delete(key);
    sessionPasswords.delete(key);
    if (!retry) return undefined;
    void notificationWindow.showWarningMessage(`SAFS：认证失败（${attempt}/3），请重新${host.auth === 'publickey' || host.private_key_path ? '选择私钥' : '输入密码'}。`);
    const fresh = { ...host };
    delete fresh.password;
    delete fresh.private_key_path;
    fresh.auth = host.auth ?? (host.private_key_path ? 'publickey' : 'password');
    return resolveStoredHostPassword(context, fresh);
  });
  context.subscriptions.push({ dispose: () => { setSshCredentialRetry(undefined); sessionPasswords.clear(); } });

  // Retain WSL VPN routing helpers; SSH sessions are native on every platform.
  setWslBundlePath(vscode.Uri.joinPath(context.extensionUri, 'resources', 'wsl').fsPath);
  setRemoteShellIntegrationBundlePath(
    vscode.Uri.joinPath(context.extensionUri, 'resources', 'shell-integration').fsPath
  );
  setKnownHostsFilePath(knownHostsFilePath());
  registry = new RemoteFolderRegistry();
  refreshTree = () => undefined;
  pool = new SftpConnectionPool(
    async (hostName, signal) => {
      const host = await resolvedHost(context, hostName);
      const session = await connectSftp(host, signal, message => bridgeOutput?.appendLine(`[SFTP] ${redactSensitiveText(message)}`));
      agentTrace('SFTP', `${host.name} 传输通道：${session.transport}`);
      return session;
    },
    // 连接/重连/断开即时刷新底栏入口与树视图；心跳仅作兜底。
    () => {
      refreshTree();
      refreshSafsEntryLabel();
      void refreshAgentCommandTerminalState().catch((error) => logAsyncFailure('刷新连接状态失败', error));
    }
  );
  await autoPrepareCli({
    enabled: cliEnabled(),
    disabled: context.globalState.get<boolean>(cliAutoPrepareDisabledKey, false),
    checked: context.globalState.get<boolean>(cliFirstRunCheckedKey, false),
    skippedNode: context.globalState.get<boolean>(cliNodeInstallSkippedKey, false)
  }, () => context.globalState.update(cliFirstRunCheckedKey, true), interactive => {
    void configureAgentInterface(context, false, interactive).catch(error => {
      logAsyncFailure('后台准备 SAFS CLI 失败，打开远程工作区时可重试', error);
    });
  });
  // 回收空闲 SFTP 连接（safs.sftp.idleConnectionTtl 秒，0 关闭），避免多主机
  // 长期挂载时连接无限累积。
  const idleTtlSec = settings().get<number>('sftp.idleConnectionTtl', 600);
  if (idleTtlSec > 0) {
    const idleTtlMs = idleTtlSec * 1000;
    const idleTimer = setInterval(() => {
      void pool.closeIdle(idleTtlMs).catch((error) =>
        logAsyncFailure('SFTP 空闲连接回收失败', error)
      );
    }, Math.min(idleTtlMs, 60_000));
    idleTimer.unref?.();
    context.subscriptions.push({ dispose: () => clearInterval(idleTimer) });
  }
  // 远程文件/目录 ↔ 本地双向同步管理器：provider 事件即时同步，低频扫描
  // 补获终端、Agent 与其他 SSH 客户端直接产生的远程变更。
  syncManager = new RemoteSyncManager(
    async (mountName) => {
      const existing = registry.get(mountName);
      if (existing) return pool.get(existing.hostName);
      // 非远程窗口（如只打开了本地目录的窗口）：按配置解析挂载并连接，
      // 这样本地变更的状态与同步也能在该窗口生效。
      const config = await readConfig();
      const mount = config.mounts.find((candidate) => candidate.name === mountName);
      if (!mount) throw new Error(`远程挂载不存在：${mountName}`);
      const folder = await ensureFolder(mount);
      return pool.get(folder.hostName);
    },
    (uri) => {
      try {
        const location = parseRemoteUri(uri.toString());
        const folder = registry.get(location.mountName);
        if (!folder) return undefined;
        return { mountName: location.mountName, remotePath: remotePathForUri(folder, location.remotePath) };
      } catch {
        return undefined;
      }
    },
    (message) => bridgeOutput?.appendLine(`[远程同步] ${message}`),
    (persist) => void saveSyncTasks(persist).catch((error) =>
      logAsyncFailure('同步状态保存失败', error)
    ),
    // 同步进度显示在 VS Code 底部中间（短暂消息，如“正在下载…”）。
    (message) => void vscode.window.setStatusBarMessage(message, 3000),
    (task) => syncCoordinator?.acquire(task.mountName, task.remotePath) ?? Promise.resolve(true),
    (task) => syncCoordinator?.release(task.mountName, task.remotePath) ?? Promise.resolve(),
    async (task) => {
      await syncCoordinator?.markReady(task.mountName, task.remotePath, task.localDir);
      await updateSyncStatusBar();
    },
    (task) => syncCoordinator?.isStopRequested(task.mountName, task.remotePath)
      ?? Promise.resolve(false),
    settings().get<number>('sftp.watchInterval', 5) * 1000,
    // 配置改名后任务可能还拿着旧名字：会话解析按当前名字走。
    (mountName) => mountRenames.get(mountName) ?? mountName,
    (task) => syncCoordinator?.requestStop(task.mountName, task.remotePath) ?? Promise.resolve()
  );
  // 恢复上次的同步任务（指纹行随任务持久化，重载后继续增量同步）。
  const storedSyncTasks = context.globalState.get<RemoteSyncTask[]>(syncTasksKey, []);
  if (storedSyncTasks.length === 0) {
    // 旧版把任务存在不带平台后缀的键上：搬过来后删掉旧键。
    const legacySyncTasks = context.globalState.get<RemoteSyncTask[]>(legacySyncTasksKey, []);
    if (legacySyncTasks.length > 0) {
      storedSyncTasks.push(...legacySyncTasks);
      await context.globalState.update(syncTasksKey, storedSyncTasks);
    }
    await context.globalState.update(legacySyncTasksKey, undefined);
  }

  // A config rename can be saved even if an earlier state migration was
  // interrupted. Normalize old persisted task names before the manager retries
  // their first baseline; otherwise it keeps looking up a mount that no longer
  // exists and leaves the history switch enabled forever.
  const currentConfig = lastReadConfig;
  const restoredSyncTasks: RemoteSyncTask[] = [];
  const restoredMountRenames = new Map<string, string>();
  for (const task of storedSyncTasks) {
    const mountName = currentConfig
      ? resolveRestoredSyncMountName(task.mountName, currentConfig)
      : task.mountName;
    if (!mountName) {
      bridgeOutput?.appendLine(
        `[同步] 忽略无法匹配当前配置的旧任务：${task.mountName}:${task.remotePath}`
      );
      await syncCoordinator?.requestStop(task.mountName, task.remotePath);
      await syncCoordinator?.clearReady(task.mountName, task.remotePath, task.localDir);
      continue;
    }
    if (mountName !== task.mountName) restoredMountRenames.set(task.mountName, mountName);
    restoredSyncTasks.push({ ...task, mountName });
  }
  if (restoredMountRenames.size > 0) {
    await rememberMountAliases(restoredMountRenames);
    await migrateConfigRenameState(context, restoredMountRenames);
  }
  const uniqueRestoredTasks = [...new Map(restoredSyncTasks.map((task) =>
    [`${task.mountName}\0${task.remotePath}`, task]
  )).values()];
  if (JSON.stringify(storedSyncTasks) !== JSON.stringify(uniqueRestoredTasks)) {
    await context.globalState.update(syncTasksKey, uniqueRestoredTasks);
  }
  for (const task of uniqueRestoredTasks) {
    void syncManager.add(task).catch((error) =>
      logAsyncFailure(`恢复同步任务失败 ${task.mountName}:${task.remotePath}`, error)
    );
  }
  void updateSyncStatusBar().catch((error) => logAsyncFailure('同步状态栏刷新失败', error));
  provider = new SftpFileSystemProvider(
    pool,
    registry,
    settings().get<number>('sftp.cacheTtl', 30) * 1000,
    settings().get<number>('sftp.watchInterval', 5) * 1000,
    (uri, kind, targetUri) => void syncManager?.notifyRemoteChange(uri, kind, targetUri),
    async mountName => {
      if (workspaceRecoveryBlocked.has(mountName)) return undefined;
      const config = await readConfig();
      const mount = config.mounts.find(candidate => candidate.name === mountName);
      return mount ? ensureFolder(mount) : undefined;
    }
  );
  // Register before connecting: authentication and SFTP initialization may wait
  // for user input or the network while VS Code is resolving the workspace URI.
  context.subscriptions.push(vscode.workspace.registerFileSystemProvider(remoteFileSystemScheme, provider, {
    isCaseSensitive: true,
    isReadonly: false
  }));
  context.subscriptions.push(provider.onDidAcceptRemoteSave(uri => {
    // Revert after the active save completes so VS Code reloads the remote version.
    setTimeout(() => {
      if (!vscode.workspace.textDocuments.some(document => document.uri.toString() === uri.toString())) return;
      void vscode.commands.executeCommand('workbench.action.files.revert', uri)
        .then(undefined, error => logAsyncFailure('重新加载远端版本失败', error));
    }, 0);
  }));
  const recoveryTimer = setInterval(() => {
    if (restoringRemoteWorkspaces) return;
    restoringRemoteWorkspaces = true;
    void preloadRemoteWorkspaces()
      .catch(error => logAsyncFailure('恢复远程工作区失败', error))
      .finally(() => { restoringRemoteWorkspaces = false; });
  }, 10_000);
  recoveryTimer.unref?.();
  context.subscriptions.push({ dispose: () => clearInterval(recoveryTimer) });

  const tree = new RemoteFoldersProvider(context);
  const remoteWorkspaces = new RemoteWorkspacesViewProvider();
  context.subscriptions.push(
    remoteWorkspaces,
    vscode.window.registerTreeDataProvider(remoteWorkspacesViewId, remoteWorkspaces),
    vscode.commands.registerCommand('safs.focusRemoteWorkspace', async (instanceId: Parameters<RemoteWorkspacesViewProvider['focus']>[0]) => {
      try { await remoteWorkspaces.focus(instanceId); }
      catch (error) { void notificationWindow.showErrorMessage(error instanceof Error ? error.message : String(error)); }
    }),
    vscode.commands.registerCommand('safs.closeRemoteWorkspace', async (item: Parameters<RemoteWorkspacesViewProvider['close']>[0]) => {
      if (!item?.record?.instanceId) return;
      try { await remoteWorkspaces.close(item); }
      catch (error) { void notificationWindow.showErrorMessage(error instanceof Error ? error.message : String(error)); }
    })
  );
  refreshTree = () => tree.refresh();
  // 用 createTreeView 而不是 registerTreeDataProvider：视图标题栏的「打开配置」
  // 需要读当前选中项，才能定位到 config.json 里对应的那一行。
  mountsTreeView = vscode.window.createTreeView(`${commandPrefix}.mounts`, {
    treeDataProvider: tree
  });
  context.subscriptions.push(
    mountsTreeView,
    provider,
    vscode.window.registerTerminalLinkProvider({
      provideTerminalLinks: (linkContext) => provideSafsTerminalLinks(linkContext),
      handleTerminalLink: (link) => guard(
        () => handleSafsTerminalLink(link as SafsTerminalLink)
      )
    }),
    vscode.window.registerWebviewViewProvider(agentActivityViewId, agentActivityView, {
      webviewOptions: { retainContextWhenHidden: true }
    }),
    { dispose: () => { void pool.close(); syncManager?.dispose(); } }
  );
  const uiOperations = new UiOperationGate();
  const command = (name: string, callback: (...args: never[]) => Promise<unknown>) => {
    context.subscriptions.push(vscode.commands.registerCommand(
      `${commandPrefix}.${name}`,
      (...args: never[]) => {
        const directoryAction = ['openFolder', 'openFolderItem', 'switchRemoteDirectory'].includes(name);
        const guardedAction = directoryAction || ['openTerminal', 'openTerminalItem', 'installAgentForwarding'].includes(name);
        return guardedAction
          ? uiOperations.run(directoryAction ? 'openDirectory' : name, () => guard(() => callback(...args)))
          : guard(() => callback(...args));
      }
    ));
  };
  command('openFolder', async (uri) => {
    await openRemoteDirectory(uri as vscode.Uri | undefined);
    tree.refresh();
  });
  command('openFolderItem', async (mount) => {
    await openDirectoryItem(mountForTreeElement(
      mount as MountConfig | HostConfig | HostGroupItem | UserItem
    ));
    tree.refresh();
  });
  command('switchRemoteDirectory', (uri) => switchRemoteDirectory(uri as vscode.Uri | undefined));
  command('searchRemoteDirectory', (uri) => searchRemoteDirectory(uri as vscode.Uri | undefined));
  command('cloneGitRepository', cloneGitRepository);
  command('completeRemoteDirectory', completeRemoteDirectory);
  command('syncToLocal', (uri) => syncToLocal(uri as vscode.Uri | undefined));
  command('syncToRemote', (uri) => syncToRemote(uri as vscode.Uri | undefined));
  command('visualSync', (uri) => syncToRemote(uri as vscode.Uri | undefined));
  command('visualDownload', (uri) => visualDownload(uri as vscode.Uri | undefined));
  command('visualUpload', (...args) => visualUpload(args as vscode.Uri[]));
  command('openTerminal', async (uri) => {
    if (uri && typeof uri === 'object' && 'scheme' in uri && (uri as vscode.Uri).scheme === remoteFileSystemScheme) {
      const location = parseRemoteUri((uri as vscode.Uri).toString());
      const config = await readConfig();
      const mount = config.mounts.find((candidate) => candidate.name === location.mountName);
      if (!mount) throw new Error(`远程目录配置不存在：${location.mountName}`);
      const folder = await ensureFolder(mount);
      const session = await pool.get(folder.hostName);
      const remotePath = remotePathForUri(folder, location.remotePath);
      const remoteCwd = await selectedRemoteDirectoryPath(session, remotePath);
      await openTerminal(context, mount, remoteCwd, config, true);
      return;
    }
    await openTerminal(context, undefined, undefined, undefined, true);
  });
  command('openTerminalItem', (mount) =>
    openTerminal(context, mountForTreeElement(
      mount as MountConfig | HostConfig | HostGroupItem | UserItem
    ), undefined, undefined, true));
  command('close', async () => {
    await disconnect();
    tree.refresh();
  });
  command('closeItem', async (mount) => {
    await disconnect(mount);
    tree.refresh();
  });
  command('status', showStatus);
  command('testLocalProxy', async () => {
    const results = await withCancellablePreparation({
      location: vscode.ProgressLocation.Notification, title: 'SAFS：正在测试本机代理连接…'
    }, token => cancellableStep(token, () => testLoopbackProxy()));
    if (!results) return;
    const detail = results.map(result => `${result.host}：${result.unavailable
      ? '无法启动本机测试服务（地址可能不可用）'
      : `${result.reachable ? '连接成功' : '连接失败'}；${result.proxyUsed === true
        ? '请求使用了代理' : result.proxyUsed === false ? '请求未使用显式代理'
          : '无法确认是否使用代理（curl 可能版本过旧）'}`}`).join('\n');
    bridgeOutput?.info(`[本机代理测试]\n${detail}`);
    handleNotification(notificationWindow.showInformationMessage('SAFS：本机代理测试完成。', viewSafsLogAction),
      selected => { if (selected === viewSafsLogAction) bridgeOutput?.show(true); }, error => logAsyncFailure('打开日志失败', error));
  });
  command('openConfig', (argument) => openConfigForArgument(argument));
  command('addRemoteDirectory', async () => {
    await addRemoteDirectoryConfig();
    tree.refresh();
  });
  command('addHostAccount', async () => {
    await addHostAccount();
    tree.refresh();
  });
  command('addHostCredentials', async (host) => {
    await addHostCredentials(context, host as HostConfig | HostGroupItem);
    tree.refresh();
  });
  command('editHostCredentials', async (element) => {
    await editHostCredentials(context, element as MountConfig | HostConfig | UserItem | undefined);
    tree.refresh();
  });
  command('openHostConfig', (group) => openConfigForArgument(group));
  command('installAgentForwarding', async () => {
    const result: { cliExecutable?: string } = cliEnabled()
      ? await configureAgentInterface(context, true)
      : (await installAgentForwardingIntegration(context), {});
    if (cliEnabled()) startAgentIpcRouterLeadership(context);
    if (result.cliExecutable) {
      bridgeOutput?.info(`[Agent CLI] 安装完成：${result.cliExecutable}`);
    }

  });
  command('uninstallAgentForwarding', async () => {
    if (cliEnabled()) {
      const removed = await uninstallGlobalCli(context);
      bridgeOutput?.info(`[Agent CLI] 已移除全局 CLI 和 Agent Skill：${removed}`);
      void notificationWindow.showInformationMessage('SAFS：CLI 和 Skill 已移除。');
    } else {
      await copyMcpUninstallPromptAndNotify(context);
    }
  });
  command('refreshExplorer', async () => {
    const config = await readConfig();
    const activeHosts = new Set((vscode.workspace.workspaceFolders ?? [])
      .filter(workspace => workspace.uri.scheme === remoteFileSystemScheme)
      .map(workspace => {
        const name = parseRemoteUri(workspace.uri.toString()).mountName;
        return config.mounts.find(mount => mount.name === name)?.host;
      }).filter((host): host is string => !!host));
    await Promise.all([...activeHosts].map(host => pool.disconnect(host)));
    await preloadRemoteWorkspaces(true);
    for (const workspace of vscode.workspace.workspaceFolders ?? []) {
      if (workspace.uri.scheme === remoteFileSystemScheme) provider.refresh(workspace.uri);
    }
    tree.refresh();
  });
  command('deleteConfigItem', async (mount) => {
    await deleteConfigItem(mount as MountConfig | HostConfig | UserItem);
    tree.refresh();
  });
  command('deleteHostGroup', async (group) => {
    await deleteHostGroup(group as HostGroupItem);
    tree.refresh();
  });
  command('openHistoryItem', async (entry: HistoryItem) => {
    // A history button may still carry the old name after a live host rename.
    const item = { ...entry, mountName: resolveMountAlias(entry.mountName, lastReadConfig, mountRenames) };
    const target = await historyOpenTarget({
      activeLocalDirectory: () => historySyncTask(item)?.localDir,
      isReady: (directory) => syncCoordinator?.isReady(item.mountName, item.path, directory),
      isStopped: () => syncCoordinator?.isStopRequested(item.mountName, item.path)
    });
    if (target.kind === 'pending') {
      bridgeOutput?.info(`[同步] 本地目录尚未准备完成；mount=${item.mountName}；path=${item.path}`);
      void notificationWindow.showInformationMessage('SAFS：目录仍在同步，请稍后再打开。');
      return;
    }
    if (target.kind === 'local') {
      await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(target.directory), true);
      return;
    }
    const config = await readConfig();
    const mount = config.mounts.find((m) => m.name === item.mountName);
    if (!mount) throw new Error(`远程目录配置不存在：${item.mountName}`);
    const folder = await ensureFolder(mount);
    const remoteRoot = folder.remoteRoot;
    if (!isRemotePathInsideRoot(remoteRoot, item.path)) {
      throw new Error(`远程目录路径无效：${item.path}`);
    }
    const forwarding = vscodeContext.globalState
      .get<string[]>(aiForwardMountsKey, []).includes(mount.name);
    if (forwarding) {
      startAgentIpcRouterLeadership(vscodeContext);
      await ensureAgentIpcRouter(vscodeContext);
    }
    const localRoot = localRootForFolder(folder);
    await ensureAgentCwdSubdirectory(localRoot, folder.remoteRoot, item.path);
    await writeLastRemoteDirectory(localRoot, folder.remoteRoot, item.path);
    setRemoteWorkspaceDisplayRoot(folder, item.path);
    await recordDirectoryHistory(vscodeContext, item.mountName, item.path);
    await openRemoteWorkspace(folder, item.path, true);
  });
  command('enableHistorySync', async (item: HistoryItem) => {
    await enableHistorySync(item);
    tree.refresh();
  });
  command('disableHistorySync', async (item: HistoryItem) => {
    await disableHistorySync(item);
    tree.refresh();
  });
  command('openTerminalFromHistory', async (item: HistoryItem) => {
    const config = await readConfig();
    const mount = config.mounts.find((m) => m.name === item.mountName);
    if (!mount) throw new Error(`远程目录配置不存在：${item.mountName}`);
    await recordDirectoryHistory(vscodeContext, item.mountName, item.path);
    await openTerminal(vscodeContext, mount, item.path, undefined, true);
  });
  command('deleteHistoryItem', async (item: HistoryItem) => {
    await deleteSyncHistory(item.path, historySyncTask(item) !== undefined, notificationWindow.showWarningMessage, {
      stop: () => stopSync(item.mountName, item.path),
      removeHistory: () => removeHistoryEntry(vscodeContext, item.mountName, item.path),
      removePair: () => removeSyncedDirectory(vscodeContext, item.mountName, item.path),
      refresh: () => tree.refresh()
    });
  });
  command('restartAgentForwardItem', async (mount) => {
    await restartAgentForwarding(mountForTreeElement(
      mount as MountConfig | HostConfig | HostGroupItem | UserItem
    ));
    tree.refresh();
  });

  // Terminal lifecycle
  context.subscriptions.push(vscode.window.onDidCloseTerminal((terminal) => {
    if (terminal === agentCommandTerminal) {
      agentCommandTerminal = undefined;
      agentCommandTerminalCwd = undefined;
      agentTerminalDirectMode = false;
      void refreshAgentCommandTerminalState();
      void publishAgentWorkspace(context);
      bridgeOutput?.info('[Agent 终端转发] 所选终端已关闭，已退出终端专用模式');
    }
    void suggestReopeningClosedTerminal(terminal).catch((error) =>
      logAsyncFailure('终端退出处理失败', error)
    );
  }));

  // Restore workspaces on startup
  await guard(restoreRemoteWorkspaces);
  // The registry must contain the restored mounts before resolving a saved URI.
  await refreshRemoteWorkspaceNames().catch(error =>
    logAsyncFailure('设置远程工作区显示名称失败', error));
  await guard(restoreSyncedLocalWorkspaceTerminal);
  const gitScm = new RemoteGitScm(async (uri) => {
    const location = parseRemoteUri(uri.toString());
    const { folder } = await mountAndFolder(location.mountName);
    const remoteCwd = remotePathForUri(folder, location.remotePath);
    return async (command, signal) => {
      if (!(vscode.workspace.workspaceFolders ?? []).some(candidate =>
        candidate.uri.scheme === uri.scheme && candidate.uri.authority === uri.authority
        && isRemotePathInsideRoot(candidate.uri.path, uri.path))) {
        throw new Error('远程 Git 工作区已关闭。');
      }
      return executeRemoteGitCommand(context, location.mountName, remoteCwd, command, signal);
    };
  }, (message) => bridgeOutput?.appendLine(`[Git] ${message}`), pushRemoteRepositoryLocally,
  pullRemoteRepositoryLocally, fetchRemoteRepositoryLocally, async (uri, git) => {
    try {
      const receipts = vscodeContext.globalState.get<Record<string, SuccessfulPushReceipt>>(
        gitPushReceiptsKey, {}
      );
      if (!Object.keys(receipts).length) return;
      const configuration = vscode.workspace.getConfiguration('safs', uri);
      const target = await resolvePushTarget(
        git, configuration.get<string>('git.pushUrl', '').trim() || undefined
      );
      const receipt = receipts[pushReceiptKey(target)];
      const result = await applySuccessfulPushReceipt(git, target, receipt);
      if (result === 'missing-object' && receipt) return {
        oid: receipt.oid, previousOid: receipt.previousOid,
        pushedCommits: receipt.pushedCommits || 1
      };
    } catch (error) {
      // Receipt reconciliation is only a display repair. Ordinary Git state
      // remains available when a repository has no valid push destination.
      bridgeOutput?.appendLine(`[Git] 跨主机推送状态未同步：${redactSensitiveText(String(error))}`);
    }
  }, async (uri, signal) => {
    const location = parseRemoteUri(uri.toString());
    const { folder } = await mountAndFolder(location.mountName);
    const root = remotePathForUri(folder, location.remotePath);
    const session = await pool.get(folder.hostName);
    const realRoot = await session.realpath(root, signal);
    const result = await discoverGitRepositories({
      kind: 'remote', root,
      runGit: (args, signal) => executeRemoteGitCommand(context, location.mountName, root, gitCommand(args), signal),
      list: async (relative, signal) => (await session.readDirectory(path.posix.resolve(root, relative), signal))
        .map(entry => ({ name: entry.name, path: path.posix.join(relative, entry.name),
          directory: entry.type === 'directory', symlink: entry.type === 'symbolic-link' }))
    }, { signal });
    if (result.truncated || result.skipped.length) {
      bridgeOutput?.appendLine(`[Git] 仓库扫描已达范围限制或跳过不可访问目录：${result.skipped.join(', ')}`);
    }
    return result.roots.map(remoteRoot => ({
      uri: vscode.Uri.joinPath(uri, path.posix.relative(realRoot, remoteRoot)),
      name: path.posix.basename(remoteRoot) || remoteRoot
    }));
  });
  const refreshGitStatus = () => {
    const repositories = gitScm.repositoriesInUse();
    statusBarGitAvailable = repositories.length > 0;
    statusBarGitTooltip = repositories.map(repository => {
      const state = repository.syncState;
      return `${repository.name}\n待提交：${repository.pendingChanges} 个文件\n待推送：${state?.ahead ?? '未知'} 个提交\n待拉取：${state?.behind ?? '未知'} 个提交`;
    }).join('\n\n');
    refreshSafsEntryLabel();
  };
  context.subscriptions.push(gitScm.onDidChangeRepositories(refreshGitStatus),
    gitScm.onDidChangeStatus(refreshGitStatus), gitScm.onDidChangeHistory(refreshGitStatus));
  refreshGitStatus();
  const gitHistory = new RemoteGitHistory(
    () => gitScm.repositoriesInUse(),
    (message) => bridgeOutput?.appendLine(`[Git] ${message}`),
    gitScm.onDidChangeRepositories, gitScm.onDidChangeHistory, false);
  const gitView = new RemoteGitView(context.extensionUri, gitScm, gitHistory, {
    root: uri => {
      const location = parseRemoteUri(uri.toString());
      const folder = registry.get(location.mountName);
      return folder ? remotePathForUri(folder, location.remotePath) : location.remotePath;
    },
    setup: setupRemoteGit
  });
  context.subscriptions.push(gitScm, gitHistory, gitView,
    vscode.window.registerWebviewViewProvider('safs.gitHistory', gitView, {
      webviewOptions: { retainContextWhenHidden: true }
    }));

  tree.refresh();

  const liveConfig = new ConfigLiveReload(lastReadConfig, () => loadConfig(configPath()), async (previous, config) => {
    const { renamed, invalidated } = configChanges(previous, config);
    lastReadConfig = config;
    // Render additions, removals and edits immediately, before any connection cleanup.
    tree.refresh();
    for (const host of invalidated) {
      sessionPasswords.delete(hostPasswordKey(host));
      pool.reset(host.name);
      for (const [terminal, info] of managedRemoteTerminals) {
        if (info.mount.host === host.name) { managedRemoteTerminals.delete(terminal); terminal.dispose(); }
      }
      for (const task of syncManager?.list() ?? []) {
        if (task.mountName === host.name) void stopSync(task.mountName, task.remotePath).catch(error => logAsyncFailure('停止旧配置同步任务失败', error));
      }
      for (const folder of registry.values().filter(folder => folder.hostName === host.name)) registry.delete(folder.mountName);
    }
    await rememberMountRenames(renamed);
    await applyMountRenames(renamed);
    await migrateConfigRenameState(context, renamed);
    for (const [terminal, info] of managedRemoteTerminals) {
      if (invalidated.some(host => host.name === info.mount.host)) {
        managedRemoteTerminals.delete(terminal); // Intentional config change must not auto-reopen an old connection.
        terminal.dispose();
      } else if (renamed.has(info.mount.name)) {
        const name = renamed.get(info.mount.name)!;
        info.mount = config.mounts.find(mount => mount.name === name) ?? { ...info.mount, name, host: name };
      }
    }
    if (invalidated.length || renamed.size) {
      await backendLifecycle.stop(); await mcpLifecycle.stop();
      backend = undefined; mcpServer = undefined; backendBoundMountName = undefined;
      await agentWorkspacePublisher.remove();
    }
    refreshSafsEntryLabel();
    tree.refresh();
    void refreshRemoteWorkspaceNames().catch(error => logAsyncFailure('同步远程工作区名称失败', error));
    void refreshAgentCommandTerminalState().catch(error => logAsyncFailure('同步 Agent 配置状态失败', error));
    for (const workspace of vscode.workspace.workspaceFolders ?? []) {
      if (workspace.uri.scheme === remoteFileSystemScheme) provider.refresh(workspace.uri);
    }
  });
  const reloadConfig = () => { void liveConfig.refresh().catch(error => logAsyncFailure('同步主机配置失败，保留上一份有效配置', error)); };
  const configFile = vscode.Uri.file(configPath());
  const configWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(
    vscode.Uri.file(path.dirname(configPath())), path.basename(configPath())
  ));
  context.subscriptions.push(configWatcher,
    configWatcher.onDidChange(reloadConfig), configWatcher.onDidCreate(reloadConfig), configWatcher.onDidDelete(reloadConfig),
    vscode.workspace.onDidSaveTextDocument(document => {
      const filePath = (value: string) => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
      if (document.uri.scheme === 'file' && filePath(document.uri.fsPath) === filePath(configFile.fsPath)) reloadConfig();
    }));

  // 每次切换到远程文件或同步镜像文件时：若设置开启则同步远程终端；
  // 重开远程窗口后首次文件激活也无条件跟随（配合标签页恢复）。
  context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor((editor) => {
    const uri = editor?.document.uri;
    if (!uri || (uri.scheme !== remoteFileSystemScheme && uri.scheme !== 'file')) return;
    void syncTerminalToActiveFile(uri).catch((error) =>
      logAsyncFailure('终端目录跟随调度失败', error)
    );
  }));
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      void updateSyncStatusBar().catch((error) =>
        logAsyncFailure('同步状态栏刷新失败', error)
      );
      if (hasRemoteWorkspaceContext() && agentCommandTerminal) {
        void setAgentCommandTerminalMode(false).catch((error) =>
          logAsyncFailure('切换工作区模式失败', error)
        );
        return;
      }
      void refreshAgentCommandTerminalState();
      const terminal = agentCommandTerminal;
      const info = terminal ? managedRemoteTerminals.get(terminal) : undefined;
      if (terminal && info) {
        queueAgentCommandTerminalRefresh(
          terminal, reportedRemoteTerminalCwd(terminal, info), true
        );
      }
    })
  );

  const refreshShellTerminalTarget = (terminal: vscode.Terminal) => {
    if (terminal !== agentCommandTerminal) return;
    const info = managedRemoteTerminals.get(terminal);
    if (!info) return;
    queueAgentCommandTerminalRefresh(
      terminal, reportedRemoteTerminalCwd(terminal, info)
    );
  };
  context.subscriptions.push(
    vscode.window.onDidChangeTerminalShellIntegration(({ terminal }) =>
      refreshShellTerminalTarget(terminal)),
    vscode.window.onDidEndTerminalShellExecution(({ terminal }) =>
      refreshShellTerminalTarget(terminal))
  );

  // Agent CLI: keep one in-extension shared IPC router alive, then start the
  // dynamic backend only in an enabled remote window.
  await guard(async () => {
    const current = currentRemoteLocation();
    let enabled = new Set(context.globalState.get<string[]>(aiForwardMountsKey, []));
    if (current && !enabled.has(current.mountName)) {
      const config = await readConfig();
      const mount = config.mounts.find((candidate) => candidate.name === current.mountName);
      if (mount) {
        agentTrace('Activate', `远程工作区 ${mount.name} 自动启用 Agent 转发`);
        try {
          await setAiForwardEnabled(mount, true);
        } catch (error) {
          if (!(error instanceof NodeRuntimeUnavailableError)) throw error;
          bridgeOutput?.appendLine('[Agent 转发] 本地 Node.js 不可用，保留远程连接，暂不启用 CLI 转发。');
        }
        enabled = new Set(context.globalState.get<string[]>(aiForwardMountsKey, []));
      }
    }
    agentTrace(
      'Activate',
      `当前远程挂载=${current?.mountName ?? '<none>'}，启用列表=${[...enabled].join(',') || '<empty>'}`
    );
    if (enabled.size > 0 && cliEnabled()) {
      agentTrace('Activate', '启动或连接共享 IPC CLI 路由器');
      startAgentIpcRouterLeadership(context);
      await ensureAgentIpcRouter(context);
      if (current && enabled.has(current.mountName)) {
        agentTrace('Activate', `挂载 ${current.mountName} 已启用，启动窗口动态 CLI 后端`);
        const config = await readConfig();
        const mount = config.mounts.find((candidate) => candidate.name === current.mountName);
        if (mount) await prepareAgentCwd(mount);
        await ensureAgentBackendServer(context);
        await publishAgentWorkspace(context);
      } else {
        agentTrace('Activate', '当前不是已启用的远程窗口，仅提供共享 IPC 路由');
      }
    } else if (enabled.size > 0) {
      await ensureAgentMcpRouter(context);
      if (current && enabled.has(current.mountName)) {
        const config = await readConfig();
        const mount = config.mounts.find((candidate) => candidate.name === current.mountName);
        if (mount) { await prepareAgentCwd(mount); await ensureAgentMcpServer(context); await publishMcpWorkspace(context); }
      }
    } else {
      agentTrace('Activate', '当前没有启用 Agent 转发的远程挂载，本地 CLI 在后台准备');
    }
  });
  startAgentWorkspacePublishing(context);

}

export async function deactivate(): Promise<void> {
  agentTrace('Deactivate', '扩展停用，清理发现记录、CLI 和连接池');
  agentCommandTerminal = undefined;
  agentCommandTerminalCwd = undefined;
  agentTerminalDirectMode = false;
  const discoveryCleanup = agentWorkspacePublisher.stop();
  backgroundAgentStopping = true;
  accountDiscoveryTasks.retain(new Set());
  await backgroundAgentRefresh?.catch(() => undefined);
  await removeBackgroundAgentWorkspaces();
  await agentActivityStore?.flush();
  agentActivityStore?.dispose();
  if (agentWorkspaceHeartbeat) clearInterval(agentWorkspaceHeartbeat);
  if (agentIpcRouterHeartbeat) clearInterval(agentIpcRouterHeartbeat);
  await discoveryCleanup;
  await backendLifecycle.stop();
  await mcpLifecycle.stop();
  backend = undefined;
  mcpServer = undefined;
  backendBoundMountName = undefined;
  await ipcRouterStart?.catch(() => undefined);
  await ipcRouter?.stop();
  await mcpRouter?.stop();
  await pool?.close();
  closeSshConnections();
}
