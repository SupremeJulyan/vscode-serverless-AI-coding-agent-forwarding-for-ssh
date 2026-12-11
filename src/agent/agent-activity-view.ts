import { notificationWindow } from '../ui/notification-window';
import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { AgentActivityStore, type AgentActivityEvent } from './agent-activity';

export const agentActivityViewId = 'safs.agentActivity';

export interface AgentTerminalTargetState {
  enabled: boolean;
  interface?: 'cli' | 'mcp';
  mode?: 'workspace' | 'terminal';
  workspaceContext?: boolean;
  workspaceMode?: 'workspace' | 'terminalDirect';
  label?: string;
  availability?: 'disabled' | 'checking' | 'ready' | 'error';
  detail?: string;
  recoveryLabel?: string;
}

export interface AgentActivityViewActions {
  terminalTarget(): AgentTerminalTargetState | Promise<AgentTerminalTargetState>;
  initialTerminalTarget?(): AgentTerminalTargetState;
  switchWorkspace(): Promise<void>;
  setWorkspaceMode?(mode: 'workspace' | 'terminalDirect'): Promise<void>;
  openTerminalDirectory(): Promise<void>;
  recoverForwarding(): Promise<void>;
  snapshotAction?(event: AgentActivityEvent, action: 'diff' | 'restore'): Promise<void>;
}

export class AgentActivityViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  private targetRevision = 0;
  private actionRunning = false;
  private previewKey: string | undefined;
  private readonly changeSubscription: { dispose(): void };

  constructor(
    private readonly store: AgentActivityStore,
    private readonly actions?: AgentActivityViewActions
  ) {
    this.changeSubscription = store.onDidChange((events) => {
      void this.view?.webview.postMessage({ type: 'state', events });
    });
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = { enableScripts: true };
    this.previewKey = undefined;
    view.webview.html = activityViewHtml(view.webview);
    view.onDidDispose(() => {
      if (this.view === view) this.view = undefined;
    });
    view.webview.onDidReceiveMessage(async (message: unknown) => {
      if (!message || typeof message !== 'object' || Array.isArray(message)) return;
      const type = (message as { type?: unknown }).type;
      if (type === 'ready') {
        await view.webview.postMessage({
          type: 'state', events: this.store.snapshot(), initial: true
        });
        await this.updateTerminalTarget();
      } else if (type === 'snapshotDiff' || type === 'snapshotRestore') {
        const id = (message as { id?: unknown }).id;
        const event = this.store.snapshot().find(item => item.id === id);
        if (!event?.snapshotId || event.snapshotExpired) return;
        try { await this.actions?.snapshotAction?.(event, type === 'snapshotDiff' ? 'diff' : 'restore'); }
        catch (error) { void notificationWindow.showErrorMessage(error instanceof Error ? error.message : String(error)); }
      } else if (type === 'setWorkspaceMode') {
        const mode = (message as { mode?: unknown }).mode;
        if (mode !== 'workspace' && mode !== 'terminalDirect') return;
        if (this.actionRunning) return;
        this.actionRunning = true;
        try {
          await view.webview.postMessage({ type: 'actionState', action: type, busy: true });
          await this.actions?.setWorkspaceMode?.(mode);
        } finally {
          this.actionRunning = false;
          await view.webview.postMessage({ type: 'actionState', busy: false });
          await this.updateTerminalTarget();
        }
      } else if (type === 'switchWorkspace'
          || type === 'openTerminalDirectory' || type === 'recoverForwarding') {
        if (this.actionRunning) return;
        this.actionRunning = true;
        try {
          await view.webview.postMessage({ type: 'actionState', action: type, busy: true });
          await this.actions?.[type]();
        } finally {
          this.actionRunning = false;
          await view.webview.postMessage({ type: 'actionState', busy: false });
          await this.updateTerminalTarget();
        }
      }
    });
  }

  async updateTerminalTarget(): Promise<void> {
    const revision = ++this.targetRevision;
    const view = this.view;
    if (!view) return;
    const initial = this.actions?.initialTerminalTarget?.();
    if (initial) {
      const key = JSON.stringify([initial.label, initial.mode, initial.interface]);
      if (key !== this.previewKey) {
        this.previewKey = key;
        await view.webview.postMessage({ type: 'terminalTarget', ...initial });
      }
    }
    const state = await this.actions?.terminalTarget() ?? { enabled: false };
    if (revision !== this.targetRevision || view !== this.view) return;
    await view.webview.postMessage({
      type: 'terminalTarget',
      ...state
    });
  }

  dispose(): void {
    this.targetRevision++;
    this.changeSubscription.dispose();
    this.view = undefined;
  }
}

export function activityViewHtml(webview: vscode.Webview): string {
  const nonce = randomBytes(18).toString('base64');
  return /* html */ `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data:; style-src ${webview.cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
  <style nonce="${nonce}">
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    body {
      margin: 0; padding: 10px; color: var(--vscode-foreground);
      background: var(--vscode-sideBar-background); font: 12px/1.45 var(--vscode-font-family);
    }
    button, select {
      color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground);
      border: 1px solid var(--vscode-widget-border, transparent); border-radius: 4px;
      font: inherit; min-height: 26px;
    }
    button { cursor: pointer; padding: 3px 8px; }
    button:hover { background: var(--vscode-button-secondaryHoverBackground); }
    button:focus-visible, select:focus-visible, summary:focus-visible {
      outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px;
    }
    .status {
      position: relative; overflow: hidden; display: grid; grid-template-columns: 38px 1fr;
      gap: 9px; align-items: center; min-height: 64px; padding: 10px;
      border: 1px solid var(--vscode-widget-border); border-radius: 8px;
      background: var(--vscode-editor-background); margin-bottom: 8px;
    }
    .orb {
      width: 36px; height: 36px; display: grid; place-items: center; position: relative;
      border: 1px solid var(--vscode-widget-border); border-radius: 11px;
      color: var(--vscode-descriptionForeground);
      background: linear-gradient(145deg, var(--vscode-editorWidget-background, var(--vscode-editor-background)), var(--vscode-sideBar-background));
      box-shadow: inset 0 1px 0 rgba(255,255,255,.12), 0 3px 8px rgba(0,0,0,.16);
    }
    .orb svg { width: 25px; height: 25px; overflow: visible; }
    .orb-frame, .orb-wave { fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; }
    .orb-frame { stroke-width: 1.15; opacity: .72; }
    .orb-wave { stroke-width: 1.55; }
    .orb-dot { fill: currentColor; }
    .status.running .orb { color: var(--vscode-progressBar-background); border-color: currentColor; }
    .status.running .orb::after {
      content: ''; position: absolute; inset: -4px; border: 2px solid var(--vscode-progressBar-background);
      border-radius: 14px; animation: pulse 1.1s ease-out infinite;
    }
    .status.running .orb-wave { stroke-dasharray: 4 2; animation: wave 1s linear infinite; }
    .status.success .orb { color: var(--vscode-testing-iconPassed, #2ea043); border-color: currentColor; }
    .status.error .orb { color: var(--vscode-testing-iconFailed, #f85149); border-color: currentColor; }
    .status.success .orb::after, .status.error .orb::after {
      position: absolute; right: -4px; bottom: -4px; display: grid; place-items: center;
      width: 15px; height: 15px; border: 2px solid var(--vscode-editor-background);
      border-radius: 50%; color: #fff; font: 700 10px/1 var(--vscode-font-family);
    }
    .status.success .orb::after { content: '✓'; background: var(--vscode-testing-iconPassed, #2ea043); }
    .status.error .orb::after { content: '!'; background: var(--vscode-testing-iconFailed, #f85149); }
    .status-title { font-weight: 600; }
    .status-detail { color: var(--vscode-descriptionForeground); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    @keyframes pulse { from { transform: scale(.8); opacity: .9; } to { transform: scale(1.35); opacity: 0; } }
    @keyframes wave { to { stroke-dashoffset: -6; } }
    .controls { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; gap: 5px; margin-bottom: 8px; }
    .agent-mode {
      display: grid; gap: 6px;
      margin-bottom: 8px; padding: 7px 8px; border: 1px solid var(--vscode-widget-border);
      border-radius: 6px; background: var(--vscode-editor-background);
    }
    .mode-switch { display: flex; align-items: center; gap: 12px; }
    .mode-label {
      color: var(--vscode-descriptionForeground); white-space: nowrap;
    }
    .mode-label.active { font-weight: 700; }
    .agent-mode-detail {
      color: var(--vscode-descriptionForeground); min-width: 0;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    select { min-width: 0; padding: 2px 4px; }
    .empty-state {
      padding: 18px 8px; text-align: center; color: var(--vscode-descriptionForeground);
      border: 1px dashed var(--vscode-widget-border); border-radius: 7px;
    }
    .timeline { display: grid; gap: 6px; }
    .event, .group {
      border-left: 3px solid var(--vscode-descriptionForeground); border-radius: 5px;
      background: var(--vscode-editor-background); padding: 7px 8px;
    }
    .event.running { border-left-color: var(--vscode-progressBar-background); }
    .event.success { border-left-color: var(--vscode-testing-iconPassed, #2ea043); }
    .event.error, .event.interrupted { border-left-color: var(--vscode-testing-iconFailed, #f85149); }
    .event-head { display: flex; gap: 6px; align-items: baseline; }
    .event-title { font-weight: 600; flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .source { color: var(--vscode-badge-foreground); background: var(--vscode-badge-background); border-radius: 8px; padding: 0 5px; font-size: 10px; }
    .meta, .target { color: var(--vscode-descriptionForeground); overflow-wrap: anywhere; }
    .target { margin-top: 2px; }
    details { margin-top: 4px; }
    summary { color: var(--vscode-textLink-foreground); cursor: pointer; }
    dl { display: grid; grid-template-columns: max-content 1fr; gap: 2px 7px; margin: 5px 0 0; }
    dt { color: var(--vscode-descriptionForeground); }
    dd { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
    .group { border-left-color: var(--vscode-charts-blue, #3794ff); }
    .group-items { display: grid; gap: 5px; margin-top: 5px; }
    .group-item { padding-top: 5px; border-top: 1px solid var(--vscode-widget-border); }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: 0.001ms !important; animation-iteration-count: 1 !important; }
    }
  </style>
</head>
<body>
  <section id="status" class="status idle" aria-live="polite">
    <div id="orb" class="orb" role="img" aria-label="空闲">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path class="orb-frame" d="M5.5 4.5h13a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2Z M3.8 8h16.4"/>
        <circle class="orb-dot" cx="6.3" cy="6.25" r=".65"/>
        <circle class="orb-dot" cx="8.65" cy="6.25" r=".65" opacity=".75"/>
        <circle class="orb-dot" cx="11" cy="6.25" r=".65" opacity=".5"/>
        <path class="orb-wave" d="M6.2 14h2.15l1.45-2.8 2.55 5 1.7-3.15h3.7"/>
      </svg>
    </div>
    <div><div id="statusTitle" class="status-title">等待 Agent 操作</div><div id="statusDetail" class="status-detail">当前远程窗口</div></div>
  </section>
  <section id="agentMode" class="agent-mode" hidden>
    <div class="mode-switch" role="group" aria-label="Agent 工具模式">
      <select id="workspaceModeSelect" aria-label="工作区操作模式" hidden>
        <option value="workspace">工作区模式</option>
        <option value="terminalDirect">终端模式</option>
      </select>
      <span id="workspaceModeLabel" class="mode-label" hidden>工作区模式</span>
      <button id="switchWorkspace" type="button" title="在当前窗口选择并打开远程目录">切换工作区</button>
      <button id="openTerminalDirectory" type="button" title="在当前窗口打开转发终端所在的远程目录" hidden>打开远程目录</button>
    </div>
    <div id="agentModeDetail" class="agent-mode-detail">使用当前远程工作区</div>
    <div id="modeCapabilities" class="agent-mode-detail" hidden>仅支持终端命令；文件、搜索和传输工具不可用。命令沿用所选终端的权限和环境。</div>
    <div id="forwardingStatus" class="agent-mode-detail" role="status"></div>
    <button id="recoverForwarding" type="button" class="action-button" hidden>重试连接</button>
  </section>
  <div class="controls">
    <select id="category" aria-label="按操作类型筛选">
      <option value="all">全部类型</option><option value="read">读取/搜索</option>
      <option value="write">修改</option><option value="command">命令</option><option value="transfer">传输</option>
    </select>
    <select id="eventStatus" aria-label="按执行状态筛选">
      <option value="all">全部状态</option><option value="running">执行中</option>
      <option value="success">成功</option><option value="error">失败/中断</option>
    </select>
    <select id="eventDate" aria-label="按日期筛选">
      <option value="all">全部日期</option>
    </select>
  </div>
  <main id="timeline" class="timeline"></main>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const timeline = document.getElementById('timeline');
    const statusCard = document.getElementById('status');
    const statusTitle = document.getElementById('statusTitle');
    const statusDetail = document.getElementById('statusDetail');
    const orb = document.getElementById('orb');
    const categoryFilter = document.getElementById('category');
    const statusFilter = document.getElementById('eventStatus');
    const dateFilter = document.getElementById('eventDate');
    const workspaceModeLabel = document.getElementById('workspaceModeLabel');
    const workspaceModeSelect = document.getElementById('workspaceModeSelect');
    const switchWorkspace = document.getElementById('switchWorkspace');
    const openTerminalDirectory = document.getElementById('openTerminalDirectory');
    const modeCapabilities = document.getElementById('modeCapabilities');
    const forwardingStatus = document.getElementById('forwardingStatus');
    const recoverForwarding = document.getElementById('recoverForwarding');
    const agentMode = document.getElementById('agentMode');
    const agentModeDetail = document.getElementById('agentModeDetail');
    let events = [];
    let idleHint = '当前远程窗口';
    let targetActionBusy = false;
    let targetChecking = false;
    let recoveryText = '重试连接';
    function updateSwitchWorkspaceLabel() {
      switchWorkspace.textContent = targetActionBusy ? '正在切换…' : '切换工作区';
    }
    function updateActionButtons() {
      switchWorkspace.disabled = targetActionBusy;
      openTerminalDirectory.disabled = targetActionBusy;
      recoverForwarding.disabled = targetActionBusy || targetChecking;
    }
    let statusTimer;
    const seenStatus = new Map();
    const labels = {
      list_remote_workspaces: '查询远程工作区',
      current_remote_file: '查看当前文件', remote_list: '列出目录', remote_read: '读取文件',
      remote_read_many: '批量读取', remote_output: '续读命令输出', remote_search: '搜索远程代码',
      remote_edit: '编辑文件', remote_write: '写入文件', remote_create_file: '创建文件', remote_create_dir: '创建目录', remote_delete: '删除路径',
      remote_chmod: '修改权限', remote_move: '移动路径', remote_upload: '上传文件',
      remote_download: '下载文件', run_remote_command: '执行远程命令'
    };
    const summaryLabels = {
      path: '路径', paths: '路径', sourcePath: '来源', targetPath: '目标', remoteDirectory: '远程目录',
      remotePath: '远程路径', localPath: '本地路径', localPaths: '本地路径', remoteCwd: '工作目录',
      query: '查询', command: '命令', editCount: '编辑项', contentBytes: '写入字节', requestCount: '请求数',
      recursive: '递归', overwrite: '覆盖', mode: '模式', exitCode: '退出码', bytes: '字节',
      completed: '已完成', discovered: '已发现', truncated: '结果截断', retentionTruncated: '保留截断',
      resultStatus: '结果'
    };
    function textElement(tag, className, value) {
      const element = document.createElement(tag);
      if (className) element.className = className;
      element.textContent = value;
      return element;
    }
    function label(event) { return labels[event.toolName] || event.toolName; }
    function displayedAgentName(event) { return event.source === 'cli' ? '' : event.agentName; }
    function target(event) {
      const value = event.summary || {};
      const targetValue = value.path || value.targetPath || value.remotePath || value.remoteDirectory
        || value.remoteCwd || value.query || value.command
        || (Array.isArray(value.paths) ? value.paths[0] : '') || event.workspaceRoot;
      return typeof targetValue === 'string' ? targetValue : '';
    }
    function statusText(value) {
      if (value === 'running') return '执行中';
      if (value === 'success') return '成功';
      if (value === 'interrupted') return '已中断';
      return '失败';
    }
    function formatDuration(event) {
      if (typeof event.durationMs !== 'number') return '';
      return event.durationMs < 1000 ? event.durationMs + ' ms' : (event.durationMs / 1000).toFixed(1) + ' s';
    }
    function formatTime(value) {
      const date = new Date(value);
      return Number.isFinite(date.getTime()) ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
    }
    function detailList(event) {
      const details = document.createElement('details');
      details.appendChild(textElement('summary', '', '查看详情'));
      const list = document.createElement('dl');
      const values = Object.assign({}, event.summary || {});
      if (event.error) values.error = event.error;
      Object.entries(values).forEach(function(entry) {
        const key = entry[0], value = entry[1];
        if (value === undefined) return;
        list.appendChild(textElement('dt', '', summaryLabels[key] || (key === 'error' ? '错误' : key)));
        list.appendChild(textElement('dd', '', Array.isArray(value) ? value.join('\\n') : String(value)));
      });
      details.appendChild(list);
      return details;
    }
    function eventCard(event, compact) {
      const card = document.createElement('article');
      card.className = 'event ' + event.status + (compact ? ' group-item' : '');
      const head = textElement('div', 'event-head', '');
      head.appendChild(textElement('span', 'event-title', label(event)));
      if (event.snapshotExpired) head.appendChild(textElement('span', 'source', '快照已失效'));
      else if (event.snapshotId) {
        [['snapshotDiff', '查看差异'], ['snapshotRestore', '还原更改']].forEach(function(action) {
          const button = textElement('button', '', action[1]);
          button.type = 'button';
          button.addEventListener('click', function() { vscode.postMessage({ type: action[0], id: event.id }); });
          head.appendChild(button);
        });
      }
      head.appendChild(textElement('span', 'source', event.source.toUpperCase()));
      card.appendChild(head);
      const destination = target(event);
      if (destination) card.appendChild(textElement('div', 'target', destination));
      const meta = [displayedAgentName(event), statusText(event.status), formatDuration(event), formatTime(event.startedAt)].filter(Boolean).join(' · ');
      card.appendChild(textElement('div', 'meta', meta));
      if (Object.keys(event.summary || {}).length || event.error) card.appendChild(detailList(event));
      return card;
    }
    function localEventDate(event) {
      const date = new Date(event.startedAt);
      if (!Number.isFinite(date.getTime())) return '';
      return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
        .map(function(part) { return String(part).padStart(2, '0'); }).join('-');
    }
    function refreshDateFilter() {
      const selected = dateFilter.value;
      const dates = Array.from(new Set(events.map(localEventDate).filter(Boolean))).sort().reverse();
      dateFilter.replaceChildren();
      ['all'].concat(dates).forEach(function(value) {
        const parts = value.split('-');
        const label = value === 'all' ? '全部日期'
          : parts[0] + '年' + Number(parts[1]) + '月' + Number(parts[2]) + '日';
        const option = textElement('option', '', label);
        option.value = value;
        dateFilter.appendChild(option);
      });
      dateFilter.value = dates.includes(selected) ? selected : 'all';
    }
    function filtered() {
      const category = categoryFilter.value;
      const state = statusFilter.value;
      const date = dateFilter.value || 'all';
      return events.filter(function(event) {
        if (category !== 'all' && event.category !== category) return false;
        if (date !== 'all' && localEventDate(event) !== date) return false;
        if (state === 'error') return event.status === 'error' || event.status === 'interrupted';
        return state === 'all' || event.status === state;
      });
    }
    function groups(values) {
      const result = [];
      values.slice().sort(function(a, b) { return Date.parse(a.startedAt) - Date.parse(b.startedAt); }).forEach(function(event) {
        const previous = result[result.length - 1];
        const items = previous && previous.items;
        const last = items && items[items.length - 1];
        if (event.category === 'read' && event.status === 'success'
            && last && last.category === 'read' && last.status === 'success'
            && last.agentName === event.agentName && last.toolName === event.toolName
            && Date.parse(event.startedAt) - Date.parse(last.startedAt) <= 2000) {
          items.push(event);
        } else {
          result.push({ items: [event] });
        }
      });
      return result.reverse();
    }
    function render() {
      timeline.replaceChildren();
      const values = filtered();
      if (!values.length) {
        timeline.appendChild(textElement('div', 'empty-state', events.length ? '当前筛选条件下没有活动' : '暂无 Agent 远程操作。' + idleHint));
        if (events.length) {
          const reset = textElement('button', '', '清除筛选');
          reset.type = 'button';
          reset.addEventListener('click', function() {
            categoryFilter.value = 'all';
            statusFilter.value = 'all';
            dateFilter.value = 'all';
            render();
          });
          timeline.appendChild(reset);
        }
        return;
      }
      groups(values).forEach(function(group) {
        if (group.items.length === 1) {
          timeline.appendChild(eventCard(group.items[0], false));
          return;
        }
        const wrapper = document.createElement('details');
        wrapper.className = 'group';
        const first = group.items[0];
        wrapper.appendChild(textElement('summary', '', [displayedAgentName(first), label(first) + ' × ' + group.items.length].filter(Boolean).join(' · ')));
        const list = textElement('div', 'group-items', '');
        group.items.slice().reverse().forEach(function(event) { list.appendChild(eventCard(event, true)); });
        wrapper.appendChild(list);
        timeline.appendChild(wrapper);
      });
    }
    function setStatus(kind, title, detail) {
      clearTimeout(statusTimer);
      statusCard.className = 'status ' + kind;
      statusTitle.textContent = title;
      statusDetail.textContent = detail || '当前远程窗口';
      orb.setAttribute('aria-label', kind === 'running' ? '执行中' : kind === 'success' ? '成功' : kind === 'error' ? '失败' : '空闲');
      if (kind === 'success' || kind === 'error') {
        statusTimer = setTimeout(function() { setStatus('idle', '等待 Agent 操作', '当前远程窗口'); }, 2000);
      }
    }
    function acceptState(message) {
      const incoming = Array.isArray(message.events) ? message.events : [];
      let completedEvent;
      if (!message.initial) {
        incoming.forEach(function(event) {
          const previous = seenStatus.get(event.id);
          if (previous !== event.status) {
            if (event.status !== 'running' && previous === 'running') {
              if (!completedEvent || Date.parse(event.completedAt || '') >= Date.parse(completedEvent.completedAt || '')) {
                completedEvent = event;
              }
            }
          }
        });
      }
      seenStatus.clear();
      incoming.forEach(function(event) { seenStatus.set(event.id, event.status); });
      events = incoming;
      refreshDateFilter();
      const running = events.slice().reverse().find(function(event) { return event.status === 'running'; });
      if (running) {
        setStatus('running', (displayedAgentName(running) ? displayedAgentName(running) + ' ' : '') + '正在' + label(running), target(running));
      } else if (completedEvent) {
        setStatus(completedEvent.status === 'success' ? 'success' : 'error',
          label(completedEvent) + statusText(completedEvent.status), target(completedEvent));
      } else if (!events.length) {
        setStatus('idle', '等待 Agent 操作', '当前远程窗口');
      }
      render();
    }
    window.addEventListener('message', function(event) {
      if (!event.data) return;
      if (event.data.type === 'actionState') {
        targetActionBusy = event.data.busy === true;
        if (event.data.action === 'switchWorkspace' || !targetActionBusy) updateSwitchWorkspaceLabel();
        openTerminalDirectory.textContent = targetActionBusy && event.data.action === 'openTerminalDirectory' ? '正在打开…' : '打开远程目录';
        recoverForwarding.textContent = targetActionBusy && event.data.action === 'recoverForwarding' ? '正在处理…' : recoveryText;
        updateActionButtons();
      }
      if (event.data.type === 'state') acceptState(event.data);
      if (event.data.type === 'terminalTarget') {
        if (event.data.interface === 'cli' || event.data.interface === 'mcp') {
          idleHint = event.data.interface === 'cli'
            ? '提示：在 Agent 中输入 /safs-cli'
            : '提示：使用 SAFS MCP 工具';
          if (!events.length) render();
        }
        const mode = event.data.mode === 'workspace' || event.data.mode === 'terminal'
          ? event.data.mode
          : event.data.enabled === true ? 'terminal' : undefined;
        updateSwitchWorkspaceLabel();
        workspaceModeSelect.value = event.data.workspaceMode === 'terminalDirect'
          ? 'terminalDirect' : 'workspace';
        workspaceModeSelect.hidden = event.data.workspaceContext !== true;
        agentMode.hidden = !mode;
        workspaceModeLabel.hidden = mode !== 'workspace' || event.data.workspaceContext === true;
        switchWorkspace.hidden = mode === 'terminal' && event.data.workspaceContext !== true;
        openTerminalDirectory.hidden = mode !== 'terminal' || event.data.workspaceContext === true;
        modeCapabilities.hidden = mode !== 'terminal';
        workspaceModeLabel.classList.toggle('active', mode === 'workspace');
        agentModeDetail.textContent = event.data.label || '尚未选择远程目标';
        const availability = event.data.availability;
        const statusLabel = { disabled: '未启用', checking: '准备中', ready: '转发就绪', error: '需要恢复' }[availability] || '';
        forwardingStatus.textContent = statusLabel + (event.data.detail ? ' · ' + event.data.detail : '');
        recoverForwarding.hidden = !event.data.recoveryLabel;
        targetChecking = availability === 'checking';
        recoveryText = event.data.recoveryLabel || '重试连接';
        if (!targetActionBusy) recoverForwarding.textContent = recoveryText;
        updateActionButtons();
      }
    });
    categoryFilter.addEventListener('change', render);
    statusFilter.addEventListener('change', render);
    dateFilter.addEventListener('change', render);
    workspaceModeSelect.addEventListener('change', function() {
      vscode.postMessage({ type: 'setWorkspaceMode', mode: workspaceModeSelect.value });
    });
    switchWorkspace.addEventListener('click', function() {
      vscode.postMessage({ type: 'switchWorkspace' });
    });
    openTerminalDirectory.addEventListener('click', function() {
      vscode.postMessage({ type: 'openTerminalDirectory' });
    });
    recoverForwarding.addEventListener('click', function() {
      recoverForwarding.disabled = true;
      vscode.postMessage({ type: 'recoverForwarding' });
    });
    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
}
