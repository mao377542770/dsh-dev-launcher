/**
 * dsh-dev-launcher — browser half (plain JavaScript, no build step).
 *
 * Registers one global sidebar panel: pick a workspace, scan it for runnable
 * package.json projects, add one with a port, and start/stop it. The console of
 * each project renders inline; nothing is written to disk.
 *
 * Every surface uses `--dsw-alias-*` theme tokens, so light/dark and the host's
 * own palette carry through. The Host half owns the processes and is reached
 * over the plugin's same-origin `/dsh-dev-launcher/api/*` routes.
 */
window.__ModuleLoader__.load({
  id: 'dsh-dev-launcher',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    const NS = 'dev-launcher.ui'
    const API = '/dsh-dev-launcher/api/'
    const PANEL_ID = 'dev-launcher'

    const zh = {
      panel: '开发启动器',
      title: '开发启动器',
      subtitle: '扫描工作区里的 package.json，配置端口后启动项目。控制台直接显示在这里。',
      add: '添加项目',
      addOne: '添加',
      refresh: '刷新',
      emptyProjects: '还没有启动项。点击「添加项目」，从扫描结果里挑一个 package.json。',
      emptyScan: '这个工作区里没有找到带 scripts 的 package.json。',
      scanning: '正在扫描工作区…',
      scanFailed: '扫描失败',
      workspaceMissing: '目录不存在',
      port: '端口',
      portPlaceholder: '如 5173',
      start: '启动',
      stop: '停止',
      restart: '重启',
      startAll: '全部启动',
      stopAll: '全部停止',
      startAllHint: '启动当前工作区的全部项目',
      stopAllHint: '停止当前工作区的全部项目',
      bulkStarting: '启动中…',
      bulkStopping: '停止中…',
      sumProjects: '个项目',
      sumRunning: '个运行中',
      bulkStartedLabel: '已启动',
      bulkSkippedLabel: '已在运行，跳过',
      bulkFailedLabel: '失败',
      bulkStoppedLabel: '已停止',
      bulkEmptyStart: '没有需要启动的项目，全部都已在运行。',
      bulkEmptyStop: '当前没有运行中的项目。',
      console: '控制台',
      hideConsole: '收起',
      edit: '编辑',
      remove: '删除',
      confirmRemove: '确认删除',
      save: '保存',
      cancel: '取消',
      close: '关闭',
      name: '名称',
      command: '命令',
      commandHint: '命令里的 {port} 会替换成端口。Vite 可以写成 pnpm dev -- --port {port}',
      portHint: '端口以 PORT / VITE_PORT 环境变量注入进程，并用于启动前的占用检查。',
      running: '运行中',
      stopped: '已停止',
      failed: '启动失败',
      stopping: '停止中…',
      starting: '启动中…',
      idle: '未启动',
      noOutput: '暂无输出',
      added: '已添加',
      addTitle: '添加启动项',
      scripts: '脚本',
      filter: '筛选目录或包名',
      noMatch: '没有匹配的 package.json',
      runningEditHint: '运行中的项目需要先停止才能修改配置。',
      consoleHint: '控制台只保留最近若干行，保存在内存里，不写入磁盘。',
      emptyWorkspaces: '还没有工作区。先在左侧添加一个工作区，再回来扫描。',
      errForbidden: '请求被拒绝：只接受本机或同源请求。',
      errPortInUse: '端口已被占用，请换一个端口，或先停止占用它的程序。',
      errAlreadyRunning: '该项目已经在运行。',
      errRunning: '请先停止该项目再修改配置。',
      errNotFound: '启动项不存在，请刷新后重试。',
      errOutsideWorkspace: '项目目录必须位于该工作区内。',
      errWorkspaceMissing: '工作区不存在，请刷新后重试。',
      errPortRequired: '命令里使用了 {port}，请先填写端口。',
      portInvalid: '端口必须是 1–65535 的数字。',
      portBusyTitle: '端口被占用',
      portBusyIntro: '端口 {port} 正被这些进程占用：',
      portBusyAsk: '结束这些进程，并用该端口启动「{name}」吗？',
      portBusyWarn: '结束进程会丢失它未保存的数据。只有确认它是这个端口的旧服务或残留进程时，才继续。',
      portBusyKill: '结束并启动',
      portBusyCancel: '取消',
      portBusyDone: '已结束占用端口 {port} 的进程，并启动「{name}」。',
      portBusyUnknown: '未知进程',
      errPortBusy: '结束占用进程后端口仍被占用，请手动处理。',
      errPortKillFailed: '无法结束占用端口的进程（可能是权限不足）。',
    }

    const en = {
      panel: 'Dev launcher',
      title: 'Dev launcher',
      subtitle: 'Scan a workspace for package.json projects, set a port, and start them. The console shows up right here.',
      add: 'Add project',
      addOne: 'Add',
      refresh: 'Refresh',
      emptyProjects: 'No launch entries yet. Use "Add project" to pick a package.json from the scan.',
      emptyScan: 'No package.json with scripts found in this workspace.',
      scanning: 'Scanning the workspace…',
      scanFailed: 'Scan failed',
      workspaceMissing: 'directory missing',
      port: 'Port',
      portPlaceholder: 'e.g. 5173',
      start: 'Start',
      stop: 'Stop',
      restart: 'Restart',
      startAll: 'Start all',
      stopAll: 'Stop all',
      startAllHint: 'Start every project in this workspace',
      stopAllHint: 'Stop every project in this workspace',
      bulkStarting: 'Starting…',
      bulkStopping: 'Stopping…',
      sumProjects: 'projects',
      sumRunning: 'running',
      bulkStartedLabel: 'Started',
      bulkSkippedLabel: 'Already running, skipped',
      bulkFailedLabel: 'Failed',
      bulkStoppedLabel: 'Stopped',
      bulkEmptyStart: 'Nothing to start; every project is already running.',
      bulkEmptyStop: 'No project is running.',
      console: 'Console',
      hideConsole: 'Hide',
      edit: 'Edit',
      remove: 'Delete',
      confirmRemove: 'Confirm delete',
      save: 'Save',
      cancel: 'Cancel',
      close: 'Close',
      name: 'Name',
      command: 'Command',
      commandHint: '`{port}` in the command is replaced with the port. For Vite: pnpm dev -- --port {port}',
      portHint: 'The port is injected as PORT / VITE_PORT and checked before start.',
      running: 'Running',
      stopped: 'Stopped',
      failed: 'Failed',
      stopping: 'Stopping…',
      starting: 'Starting…',
      idle: 'Not started',
      noOutput: 'No output yet',
      added: 'Added',
      addTitle: 'Add launch entry',
      scripts: 'Script',
      filter: 'Filter by directory or package',
      noMatch: 'No matching package.json',
      runningEditHint: 'Stop the project before changing its settings.',
      consoleHint: 'The console keeps the latest lines in memory only; nothing is written to disk.',
      emptyWorkspaces: 'No workspace yet. Add one from the left sidebar, then scan again.',
      errForbidden: 'Request rejected: loopback or same-origin only.',
      errPortInUse: 'That port is already in use. Pick another port or stop the process holding it.',
      errAlreadyRunning: 'This project is already running.',
      errRunning: 'Stop the project before changing its settings.',
      errNotFound: 'Launch entry not found. Refresh and try again.',
      errOutsideWorkspace: 'The project directory must stay inside the workspace.',
      errWorkspaceMissing: 'Workspace not found. Refresh and try again.',
      errPortRequired: 'The command uses {port}; fill the port in first.',
      portInvalid: 'The port must be a number between 1 and 65535.',
      portBusyTitle: 'Port in use',
      portBusyIntro: 'Port {port} is held by:',
      portBusyAsk: 'End these processes and start "{name}" on port {port}?',
      portBusyWarn: 'Ending a process loses its unsaved work. Continue only when this is the old server or a leftover process on that port.',
      portBusyKill: 'End and start',
      portBusyCancel: 'Cancel',
      portBusyDone: 'Ended the process on port {port} and started "{name}".',
      portBusyUnknown: 'Unknown process',
      errPortBusy: 'The port is still in use after ending the process. Handle it manually.',
      errPortKillFailed: 'Could not end the process on that port (permissions may be missing).',
    }

    const CSS = `
.dl-page { display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; overflow: hidden;
  color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); font-size: 14px; line-height: 1.55; }
.dl-scroll { flex: 1; min-height: 0; overflow: auto; scrollbar-gutter: stable; }
.dl-content { max-width: 960px; margin: 0 auto; padding: 0 clamp(20px, 4vw, 48px) 56px; }
.dl-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 16px;
  padding-top: 28px; margin-bottom: 20px; }
[data-platform='darwin'] .dl-head { padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px)); }
.dl-head h1 { margin: 0; font-size: 20px; line-height: 28px; font-weight: 500; }
.dl-sub { margin: 6px 0 0; max-width: 640px; font-size: 13px; color: var(--dsw-alias-label-secondary); }
.dl-head-actions { display: flex; gap: 8px; flex-wrap: wrap; }

.dl-btn { display: inline-flex; align-items: center; gap: 4px; height: 28px; padding: 0 10px; border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; cursor: pointer; white-space: nowrap; }
.dl-btn:hover:not(:disabled) { border-color: var(--dsw-alias-label-secondary); }
.dl-btn:disabled { opacity: .5; cursor: default; }
.dl-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dl-btn-primary { background: var(--dsw-alias-brand-primary); border-color: transparent;
  color: var(--dsw-alias-bg-base); }
.dl-btn-primary:hover:not(:disabled) { border-color: transparent; opacity: .88; }
.dl-btn-danger { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
.dl-btn-link { border-color: transparent; background: transparent; color: var(--dsw-alias-label-secondary); }
.dl-btn-link:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }

.dl-alert { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin: 0 0 14px;
  padding: 8px 12px; border-radius: 8px; font-size: 13px;
  border: 1px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary);
  background: var(--dsw-alias-bg-layer-1); }
.dl-alert-note { border-color: var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); }

.dl-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 18px; padding-bottom: 10px;
  border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dl-tab { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 12px; border-radius: 14px;
  border: 1px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary);
  font: inherit; font-size: 13px; cursor: pointer; max-width: 260px; }
.dl-tab span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-tab:hover { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.dl-tab[data-active='true'] { background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-primary); }
.dl-tab:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }

.dl-bulk { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  margin: 0 0 12px; }
.dl-bulk-sum { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dl-bulk-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

.dl-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1);
  margin-bottom: 10px; overflow: hidden; box-shadow: 0 1px 2px rgba(0, 0, 0, .04); }
.dl-card-main { display: flex; align-items: center; gap: 12px; padding: 12px 14px; flex-wrap: wrap; }
.dl-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
.dl-dot[data-state='running'] { background: var(--dsw-alias-state-success-primary); }
.dl-dot[data-state='starting'] { background: var(--dsw-alias-state-warn-primary); }
.dl-dot[data-state='stopping'] { background: var(--dsw-alias-state-warn-primary); }
.dl-dot[data-state='failed'] { background: var(--dsw-alias-state-error-primary); }
.dl-titles { flex: 1 1 220px; min-width: 0; }
.dl-name { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 500;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-chip { flex: none; padding: 0 6px; border-radius: 6px; font-size: 11px; line-height: 18px; font-weight: 400;
  color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l2); }
.dl-meta { margin-top: 2px; font-size: 12px; color: var(--dsw-alias-label-secondary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-meta code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; }
.dl-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dl-port-wrap { display: inline-flex; align-items: center; gap: 4px; height: 28px; padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-base); }
.dl-port-wrap:focus-within { border-color: var(--dsw-alias-brand-primary); }
.dl-port-label { font-size: 11px; color: var(--dsw-alias-label-secondary); }
.dl-port { width: 62px; border: 0; background: transparent; color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 13px; outline: none; }
.dl-port[data-invalid='true'] { color: var(--dsw-alias-state-error-primary); }
.dl-status { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dl-status[data-state='running'] { color: var(--dsw-alias-state-success-primary); }
.dl-status[data-state='failed'] { color: var(--dsw-alias-state-error-primary); }

.dl-console { border-top: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); }
.dl-console-box { max-height: 300px; overflow: auto; padding: 10px 12px; margin: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.5;
  color: var(--dsw-alias-label-secondary); white-space: pre-wrap; word-break: break-word; }
.dl-line-err { color: var(--dsw-alias-state-error-primary); }
.dl-line-sys { color: var(--dsw-alias-label-primary); opacity: .75; }
.dl-console-foot { display: flex; justify-content: space-between; gap: 12px; padding: 4px 12px 8px;
  font-size: 11px; color: var(--dsw-alias-label-secondary); }

.dl-empty { padding: 36px 16px; text-align: center; font-size: 13px; color: var(--dsw-alias-label-secondary);
  border: 1px dashed var(--dsw-alias-border-l2); border-radius: 10px; }
.dl-hint { margin: 22px 0 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }

.dl-backdrop { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center;
  padding: 24px; background: rgba(0, 0, 0, .48); }
.dl-dialog { display: flex; flex-direction: column; width: min(720px, 100%); max-height: min(720px, 100%);
  border-radius: 12px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 18px 48px rgba(0, 0, 0, .38); overflow: hidden; }
.dl-dialog-head { display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 14px 18px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dl-dialog-head h2 { margin: 0; font-size: 15px; font-weight: 500; }
.dl-dialog-body { flex: 1; min-height: 0; overflow: auto; padding: 16px 18px; }
.dl-dialog-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px;
  border-top: 1px solid var(--dsw-alias-border-l1); }
.dl-field { display: block; margin-bottom: 14px; }
.dl-field-label { display: block; margin-bottom: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dl-input { width: 100%; height: 32px; padding: 0 10px; border-radius: 8px; font: inherit; font-size: 13px;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary); outline: none; }
.dl-input:focus { border-color: var(--dsw-alias-brand-primary); }
.dl-help { margin: 6px 0 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dl-owners { margin: 0; padding-left: 18px; font-size: 12.5px; line-height: 1.7;
  color: var(--dsw-alias-label-secondary); }

.dl-cand { display: flex; align-items: center; gap: 10px; padding: 10px 0; flex-wrap: wrap;
  border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dl-cand:last-child { border-bottom: 0; }
.dl-cand-main { flex: 1 1 240px; min-width: 0; }
.dl-cand-name { font-size: 13px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-cand-path { font-size: 12px; color: var(--dsw-alias-label-secondary); overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; }
.dl-select { height: 28px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12.5px; padding: 0 6px; }
.dl-cand-actions { display: flex; align-items: center; gap: 6px; }
.dl-scanbar { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.dl-scanbar .dl-input { height: 30px; }
`

    /**
     * One JSON call into this plugin's Host half.
     * @param {string} method - route name after the prefix.
     * @param {object} [payload]
     * @returns {Promise<any>}
     */
    async function api(method, payload) {
      let response
      try {
        response = await fetch(API + method, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload ?? {}),
        })
      } catch (error) {
        throw new Error('无法连接插件后端：' + (error && error.message ? error.message : String(error)))
      }
      let body = null
      try {
        body = await response.json()
      } catch {
        body = null
      }
      if (body === null || body.ok !== true) {
        const error = new Error(body && body.error && body.error.message ? body.error.message : 'HTTP ' + response.status)
        error.code = body && body.error && body.error.code ? body.error.code : 'http-' + response.status
        error.status = response.status
        error.details = body && body.error && body.error.details ? body.error.details : undefined
        throw error
      }
      return body.data
    }

    /**
     * Localized text for a failed call, falling back to the Host message.
     * @param {(key: string) => string} t
     * @param {any} error
     * @returns {string}
     */
    function errorText(t, error) {
      const code = error && error.code ? String(error.code) : ''
      if (code === 'port-in-use') return t('errPortInUse')
      if (code === 'port-busy') return t('errPortBusy')
      if (code === 'port-kill-failed') return t('errPortKillFailed')
      if (code === 'already-running') return t('errAlreadyRunning')
      if (code === 'running') return t('errRunning')
      if (code === 'not-found') return t('errNotFound')
      if (code === 'outside-workspace') return t('errOutsideWorkspace')
      if (code === 'workspace-missing') return t('errWorkspaceMissing')
      if (code === 'port-required') return t('errPortRequired')
      if (code === 'forbidden') return t('errForbidden')
      return error && error.message ? String(error.message) : String(error)
    }

    /**
     * Replace `{name}` placeholders in one localized string.
     * @param {string} template - dictionary text.
     * @param {Record<string, string | number>} values - substitutions.
     * @returns {string}
     */
    function fill(template, values) {
      return template.replace(/\{(\w+)\}/g, (match, key) =>
        values[key] === undefined ? match : String(values[key]))
    }

    /**
     * Sidebar glyph: a terminal window with a play prompt.
     * @param {{ size?: number, active?: boolean }} props
     */
    function PanelIcon({ size = 20, active = false }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: active ? 1.9 : 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        style: { display: 'block' },
      },
        h('rect', { x: 2.6, y: 4.2, width: 18.8, height: 15.6, rx: 3.2 }),
        h('path', { d: 'M7.2 9.4l2.7 2.4-2.7 2.4' }),
        h('path', { d: 'M12.4 14.8h4.2' }),
      )
    }

    /**
     * Status text for one process entry.
     * @param {{ t: (key: string) => string, status?: string }} input
     */
    function statusText(t, status) {
      if (status === 'running') return t('running')
      if (status === 'starting') return t('starting')
      if (status === 'stopping') return t('stopping')
      if (status === 'failed') return t('failed')
      if (status === 'stopped') return t('stopped')
      return t('idle')
    }

    /**
     * Console of one project: incremental pull, stick-to-bottom, no disk file.
     * @param {{ projectId: string, status: string, t: (key: string) => string }} props
     */
    function ProjectConsole({ projectId, status, t }) {
      const [lines, setLines] = useState([])
      const [state, setState] = useState(status)
      const seq = useRef(0)
      const boxRef = useRef(null)
      const stick = useRef(true)

      useEffect(() => {
        let disposed = false
        const pull = async () => {
          try {
            const data = await api('logs', { id: projectId, from: seq.current })
            if (disposed) return
            if (data.lines.length > 0) {
              setLines(previous => previous.concat(data.lines).slice(-800))
            }
            if (typeof data.next === 'number') seq.current = data.next
            if (data.status) setState(data.status)
          } catch {
            // The Host is restarting or the entry is gone; the next tick retries.
          }
        }
        void pull()
        const timer = setInterval(() => { if (!document.hidden) void pull() }, 1200)
        return () => { disposed = true; clearInterval(timer) }
      }, [projectId])

      useEffect(() => {
        const box = boxRef.current
        if (box !== null && stick.current) box.scrollTop = box.scrollHeight
      }, [lines])

      const onScroll = () => {
        const box = boxRef.current
        if (box === null) return
        stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 24
      }

      return h('div', { className: 'dl-console' },
        h('pre', { className: 'dl-console-box', ref: boxRef, onScroll },
          lines.length === 0
            ? h('div', { className: 'dl-line-sys' }, t('noOutput'))
            : lines.map(line => h('div', { key: line.seq, className: 'dl-line dl-line-' + line.stream }, line.text === '' ? '\u00a0' : line.text)),
        ),
        h('div', { className: 'dl-console-foot' },
          h('span', null, statusText(t, state)),
          h('span', null, t('consoleHint')),
        ),
      )
    }

    /**
     * One launch entry: status, inline port, actions, and its console.
     * @param {object} props
     */
    function ProjectRow({ project, process, t, busy, onStart, onStop, onRestart, onRemove, onSavePort, onEdit }) {
      const [portDraft, setPortDraft] = useState(project.port === null ? '' : String(project.port))
      const [open, setOpen] = useState(false)
      const [confirming, setConfirming] = useState(false)
      const [notice, setNotice] = useState('')
      const status = process && process.status ? process.status : 'idle'
      const active = status === 'running' || status === 'starting' || status === 'stopping'

      useEffect(() => {
        setPortDraft(project.port === null ? '' : String(project.port))
      }, [project.port])

      useEffect(() => {
        if (!confirming) return undefined
        const timer = setTimeout(() => setConfirming(false), 4000)
        return () => clearTimeout(timer)
      }, [confirming])

      const commitPort = useCallback(async () => {
        const trimmed = portDraft.trim()
        if (trimmed !== '' && !/^\d{1,5}$/.test(trimmed)) {
          setNotice(t('portInvalid'))
          return
        }
        const next = trimmed === '' ? null : Number(trimmed)
        if (next === project.port) return
        try {
          await onSavePort(project, next)
          setNotice('')
        } catch (error) {
          setNotice(error.message || String(error))
        }
      }, [portDraft, project, onSavePort, t])

      return h('div', { className: 'dl-card' },
        h('div', { className: 'dl-card-main' },
          h('span', { className: 'dl-dot', 'data-state': status, 'aria-hidden': true }),
          h('div', { className: 'dl-titles' },
            h('div', { className: 'dl-name' },
              h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, project.name),
              project.script ? h('span', { className: 'dl-chip' }, project.script) : null,
              active && process && process.pid ? h('span', { className: 'dl-chip' }, 'PID ' + process.pid) : null,
            ),
            h('div', { className: 'dl-meta' },
              h('span', null, project.rel === '.' ? '.' : project.rel),
              h('span', null, ' · '),
              h('code', null, project.command),
            ),
          ),
          h('div', { className: 'dl-actions' },
            h('label', { className: 'dl-port-wrap', title: t('portHint') },
              h('span', { className: 'dl-port-label' }, ':'),
              h('input', {
                className: 'dl-port',
                inputMode: 'numeric',
                value: portDraft,
                placeholder: t('portPlaceholder'),
                'aria-label': t('port'),
                onChange: event => setPortDraft(event.target.value.replace(/[^\d]/g, '')),
                onBlur: () => { void commitPort() },
                onKeyDown: event => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    event.currentTarget.blur()
                  }
                },
                disabled: active,
              }),
            ),
            active
              ? h('button', { className: 'dl-btn', disabled: busy, onClick: () => onStop(project) }, t('stop'))
              : h('button', { className: 'dl-btn dl-btn-primary', disabled: busy, onClick: () => onStart(project) }, t('start')),
            h('button', { className: 'dl-btn', disabled: busy, onClick: () => onRestart(project) }, t('restart')),
            h('button', {
              className: 'dl-btn dl-btn-link',
              onClick: () => setOpen(value => !value),
              'aria-expanded': open,
            }, open ? t('hideConsole') : t('console')),
            h('button', {
              className: 'dl-btn dl-btn-link',
              disabled: active,
              title: active ? t('runningEditHint') : undefined,
              onClick: () => onEdit(project),
            }, t('edit')),
            confirming
              ? h('button', {
                className: 'dl-btn dl-btn-danger',
                onClick: async () => {
                  setConfirming(false)
                  await onRemove(project)
                },
              }, t('confirmRemove'))
              : h('button', {
                className: 'dl-btn dl-btn-link',
                onClick: () => setConfirming(true),
              }, t('remove')),
          ),
        ),
        notice !== '' ? h('div', { className: 'dl-alert', style: { margin: '0 14px 10px' } }, notice) : null,
        open ? h(ProjectConsole, { projectId: project.id, status, t }) : null,
      )
    }

    /**
     * Dialog that lists the scan result of one workspace and adds entries.
     * @param {{ workspace: object, t: Function, onClose: Function, onAdded: Function }} props
     */
    function AddDialog({ workspace, t, onClose, onAdded }) {
      const [scan, setScan] = useState(null)
      const [error, setError] = useState('')
      const [filter, setFilter] = useState('')
      const [drafts, setDrafts] = useState({})
      const [added, setAdded] = useState({})
      const [pending, setPending] = useState('')
      const dialogRef = useRef(null)

      const load = useCallback(async () => {
        setScan(null)
        setError('')
        try {
          const data = await api('scan', { workspaceId: workspace.id })
          setScan(data)
        } catch (failure) {
          setError(errorText(t, failure))
        }
      }, [workspace.id, t])

      useEffect(() => { void load() }, [load])

      useEffect(() => {
        const onKey = (event) => { if (event.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        const focusTimer = setTimeout(() => {
          if (dialogRef.current !== null) {
            const input = dialogRef.current.querySelector('input,select,button')
            if (input !== null) input.focus()
          }
        }, 0)
        return () => {
          window.removeEventListener('keydown', onKey)
          clearTimeout(focusTimer)
        }
      }, [onClose])

      const candidates = scan && Array.isArray(scan.candidates) ? scan.candidates : []
      const visible = useMemo(() => {
        const query = filter.trim().toLowerCase()
        if (query === '') return candidates
        return candidates.filter(candidate =>
          candidate.rel.toLowerCase().includes(query) || candidate.name.toLowerCase().includes(query))
      }, [candidates, filter])

      const draftOf = (candidate) => {
        const existing = drafts[candidate.dir]
        if (existing !== undefined) return existing
        const first = candidate.scripts.length > 0 ? candidate.scripts[0] : null
        return { script: first ? first.name : '', port: '' }
      }

      const patchDraft = (candidate, patch) => {
        setDrafts(previous => ({ ...previous, [candidate.dir]: { ...draftOf(candidate), ...patch } }))
      }

      const add = async (candidate) => {
        const draft = draftOf(candidate)
        const chosen = candidate.scripts.find(item => item.name === draft.script) || candidate.scripts[0]
        if (chosen === undefined) return
        setPending(candidate.dir)
        try {
          await api('add', {
            workspaceId: workspace.id,
            dir: candidate.dir,
            name: candidate.name,
            script: chosen.name,
            command: chosen.command,
            port: draft.port.trim() === '' ? null : Number(draft.port),
          })
          setAdded(previous => ({ ...previous, [candidate.dir]: true }))
          onAdded()
        } catch (failure) {
          setError(errorText(t, failure))
        } finally {
          setPending('')
        }
      }

      return h('div', {
        className: 'dl-backdrop',
        onMouseDown: event => { if (event.target === event.currentTarget) onClose() },
      },
        h('div', {
          className: 'dl-dialog',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('addTitle'),
          ref: dialogRef,
        },
          h('div', { className: 'dl-dialog-head' },
            h('h2', null, t('addTitle')),
            h('span', { className: 'dl-chip' }, workspace.title),
            h('button', { className: 'dl-btn dl-btn-link', onClick: onClose, 'aria-label': t('close') }, '✕'),
          ),
          h('div', { className: 'dl-dialog-body' },
            error !== '' ? h('div', { className: 'dl-alert' }, error) : null,
            h('div', { className: 'dl-scanbar' },
              h('input', {
                className: 'dl-input',
                value: filter,
                placeholder: t('filter'),
                onChange: event => setFilter(event.target.value),
              }),
              h('button', { className: 'dl-btn', onClick: () => { void load() } }, t('refresh')),
            ),
            scan === null
              ? h('div', { className: 'dl-empty' }, error === '' ? t('scanning') : t('scanFailed'))
              : visible.length === 0
                ? h('div', { className: 'dl-empty' }, filter.trim() === '' ? t('emptyScan') : t('noMatch'))
                : visible.map(candidate => {
                  const draft = draftOf(candidate)
                  const isAdded = added[candidate.dir] === true
                  return h('div', { className: 'dl-cand', key: candidate.dir },
                    h('div', { className: 'dl-cand-main' },
                      h('div', { className: 'dl-cand-name' }, candidate.name, candidate.version ? h('span', { className: 'dl-chip', style: { marginLeft: '6px' } }, candidate.version) : null),
                      h('div', { className: 'dl-cand-path', title: candidate.dir }, candidate.rel === '.' ? '.' : candidate.rel),
                    ),
                    h('select', {
                      className: 'dl-select',
                      value: draft.script,
                      'aria-label': t('scripts'),
                      onChange: event => patchDraft(candidate, { script: event.target.value }),
                      disabled: isAdded,
                    }, candidate.scripts.map(item => h('option', { key: item.name, value: item.name }, item.name))),
                    h('input', {
                      className: 'dl-input',
                      style: { width: '84px', height: '28px' },
                      inputMode: 'numeric',
                      value: draft.port,
                      placeholder: t('port'),
                      'aria-label': t('port'),
                      onChange: event => patchDraft(candidate, { port: event.target.value.replace(/[^\d]/g, '') }),
                      disabled: isAdded,
                    }),
                    h('button', {
                      className: 'dl-btn dl-btn-primary',
                      disabled: isAdded || pending === candidate.dir,
                      onClick: () => { void add(candidate) },
                    }, isAdded ? t('added') : t('addOne')),
                  )
                }),
          ),
          h('div', { className: 'dl-dialog-foot' },
            h('button', { className: 'dl-btn', onClick: onClose }, t('close')),
          ),
        ),
      )
    }

    /**
     * Confirmation shown when the chosen port is held by another process: the
     * user either cancels or allows ending those processes and starting anyway.
     * @param {{ prompt: { project: object, port: number, owners: object[] }, t: Function, onCancel: Function, onConfirm: Function }} props
     */
    function PortBusyDialog({ prompt, t, onCancel, onConfirm }) {
      const cancelRef = useRef(null)

      useEffect(() => {
        const onKey = (event) => { if (event.key === 'Escape') onCancel() }
        window.addEventListener('keydown', onKey)
        // Focus the safe choice so a stray Enter cannot kill a process.
        const timer = setTimeout(() => {
          if (cancelRef.current !== null) cancelRef.current.focus()
        }, 0)
        return () => {
          window.removeEventListener('keydown', onKey)
          clearTimeout(timer)
        }
      }, [onCancel])

      return h('div', {
        className: 'dl-backdrop',
        onMouseDown: event => { if (event.target === event.currentTarget) onCancel() },
      },
        h('div', {
          className: 'dl-dialog',
          role: 'alertdialog',
          'aria-modal': 'true',
          'aria-label': t('portBusyTitle'),
          style: { width: 'min(520px, 100%)' },
        },
          h('div', { className: 'dl-dialog-head' },
            h('h2', null, t('portBusyTitle')),
            h('span', { className: 'dl-chip' }, ':' + prompt.port),
          ),
          h('div', { className: 'dl-dialog-body' },
            h('p', { style: { margin: '0 0 8px' } }, fill(t('portBusyIntro'), { port: prompt.port })),
            h('ul', { className: 'dl-owners' }, prompt.owners.map(owner =>
              h('li', { key: owner.pid },
                (owner.name === '' ? t('portBusyUnknown') : owner.name) + '（PID ' + owner.pid + '）'))),
            h('p', { className: 'dl-help', style: { marginTop: '14px' } },
              fill(t('portBusyAsk'), { port: prompt.port, name: prompt.project.name })),
            h('p', { className: 'dl-help', style: { color: 'var(--dsw-alias-state-error-primary)' } }, t('portBusyWarn')),
          ),
          h('div', { className: 'dl-dialog-foot' },
            h('button', { className: 'dl-btn', ref: cancelRef, onClick: onCancel }, t('portBusyCancel')),
            h('button', { className: 'dl-btn dl-btn-primary', onClick: onConfirm }, t('portBusyKill')),
          ),
        ),
      )
    }

    /**
     * Dialog that edits name, command, port, and URL of one entry.
     * @param {{ project: object, t: Function, onClose: Function, onSaved: Function }} props
     */
    function EditDialog({ project, t, onClose, onSaved }) {
      const [name, setName] = useState(project.name)
      const [command, setCommand] = useState(project.command)
      const [port, setPort] = useState(project.port === null ? '' : String(project.port))
      const [error, setError] = useState('')
      const [saving, setSaving] = useState(false)
      const dialogRef = useRef(null)

      useEffect(() => {
        const onKey = (event) => { if (event.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onClose])

      const save = async () => {
        setSaving(true)
        setError('')
        try {
          await api('update', {
            id: project.id,
            name,
            command,
            port: port.trim() === '' ? null : Number(port),
          })
          onSaved()
          onClose()
        } catch (failure) {
          setError(errorText(t, failure))
        } finally {
          setSaving(false)
        }
      }

      return h('div', {
        className: 'dl-backdrop',
        onMouseDown: event => { if (event.target === event.currentTarget) onClose() },
      },
        h('div', { className: 'dl-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('edit'), ref: dialogRef, style: { width: 'min(560px, 100%)' } },
          h('div', { className: 'dl-dialog-head' },
            h('h2', null, t('edit')),
            h('span', { className: 'dl-chip' }, project.rel === '.' ? project.name : project.rel),
            h('button', { className: 'dl-btn dl-btn-link', onClick: onClose, 'aria-label': t('close') }, '✕'),
          ),
          h('div', { className: 'dl-dialog-body' },
            error !== '' ? h('div', { className: 'dl-alert' }, error) : null,
            h('label', { className: 'dl-field' },
              h('span', { className: 'dl-field-label' }, t('name')),
              h('input', { className: 'dl-input', value: name, onChange: event => setName(event.target.value) }),
            ),
            h('label', { className: 'dl-field' },
              h('span', { className: 'dl-field-label' }, t('port')),
              h('input', {
                className: 'dl-input',
                inputMode: 'numeric',
                value: port,
                placeholder: t('portPlaceholder'),
                onChange: event => setPort(event.target.value.replace(/[^\d]/g, '')),
              }),
              h('p', { className: 'dl-help' }, t('portHint')),
            ),
            h('label', { className: 'dl-field' },
              h('span', { className: 'dl-field-label' }, t('command')),
              h('input', { className: 'dl-input', value: command, onChange: event => setCommand(event.target.value) }),
              h('p', { className: 'dl-help' }, t('commandHint')),
            ),
          ),
          h('div', { className: 'dl-dialog-foot' },
            h('button', { className: 'dl-btn', onClick: onClose }, t('cancel')),
            h('button', { className: 'dl-btn dl-btn-primary', disabled: saving || name.trim() === '' || command.trim() === '', onClick: () => { void save() } }, t('save')),
          ),
        ),
      )
    }

    /**
     * The panel page.
     * @param {{ t?: (key: string) => string }} props
     */
    function LauncherPage(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const [frame, setFrame] = useState(null)
      const [workspaceId, setWorkspaceId] = useState('')
      const [error, setError] = useState('')
      const [connectionError, setConnectionError] = useState('')
      const [busy, setBusy] = useState({})
      const [addOpen, setAddOpen] = useState(false)
      const [editing, setEditing] = useState(null)
      const [bulk, setBulk] = useState('')
      const [notice, setNotice] = useState(null)
      const [portPrompt, setPortPrompt] = useState(null)
      const workspaceRef = useRef('')

      const refresh = useCallback(async () => {
        try {
          const data = await api('state')
          setFrame(data)
          setConnectionError('')
          const ids = data.workspaces.map(item => item.id)
          if (!ids.includes(workspaceRef.current)) {
            workspaceRef.current = ids.length > 0 ? ids[0] : ''
            setWorkspaceId(workspaceRef.current)
          }
        } catch (failure) {
          // A poll failure is a connection banner, not an action error: it must
          // not overwrite (or be overwritten by) an error the user needs to read.
          setConnectionError(errorText(t, failure))
        }
      }, [t])

      useEffect(() => {
        void refresh()
        const timer = setInterval(() => { if (!document.hidden) void refresh() }, 2500)
        return () => clearInterval(timer)
      }, [refresh])

      const selectWorkspace = (id) => {
        workspaceRef.current = id
        setWorkspaceId(id)
        setNotice(null)
        setError('')
      }

      const run = async (id, work) => {
        setBusy(previous => ({ ...previous, [id]: true }))
        setError('')
        try {
          await work()
        } catch (failure) {
          setError(errorText(t, failure))
        } finally {
          setBusy(previous => ({ ...previous, [id]: false }))
          void refresh()
        }
      }

      /**
       * Start one project. A port conflict comes back with the listening pids,
       * so the panel can ask before ending them instead of only printing an error.
       * @param {object} project
       */
      const start = async (project) => {
        if (busy[project.id] === true) return
        setBusy(previous => ({ ...previous, [project.id]: true }))
        setError('')
        try {
          await api('start', { id: project.id })
        } catch (failure) {
          const details = failure && typeof failure.details === 'object' && failure.details !== null
            ? failure.details
            : {}
          const owners = Array.isArray(details.owners)
            ? details.owners.filter(owner => owner !== null && typeof owner === 'object' && Number.isInteger(owner.pid))
            : []
          if (failure && failure.code === 'port-in-use' && owners.length > 0) {
            setPortPrompt({
              project,
              port: Number.isInteger(details.port) ? details.port : project.port,
              owners,
            })
          } else {
            setError(errorText(t, failure))
          }
        } finally {
          setBusy(previous => ({ ...previous, [project.id]: false }))
          void refresh()
        }
      }

      /**
       * The confirmation dialog's action: start again with `force`, which makes
       * the Host re-discover the listeners and end them before spawning.
       */
      const killAndStart = async () => {
        const prompt = portPrompt
        setPortPrompt(null)
        if (prompt === null) return
        const { project } = prompt
        setBusy(previous => ({ ...previous, [project.id]: true }))
        setError('')
        try {
          await api('start', { id: project.id, force: true })
          setNotice({
            kind: 'ok',
            text: fill(t('portBusyDone'), { port: prompt.port, name: project.name }),
          })
        } catch (failure) {
          setError(errorText(t, failure))
        } finally {
          setBusy(previous => ({ ...previous, [project.id]: false }))
          void refresh()
        }
      }

      const stop = (project) => run(project.id, () => api('stop', { id: project.id }))
      const restart = (project) => run(project.id, () => api('restart', { id: project.id }))
      const remove = (project) => run(project.id, () => api('remove', { id: project.id }))

      /**
       * Start or stop every project of the current workspace in one call and
       * turn the Host's per-project outcome into one summary line.
       * @param {'start' | 'stop'} mode
       */
      const runBulk = async (mode) => {
        if (bulk !== '') return
        setBulk(mode)
        setError('')
        setNotice(null)
        try {
          const data = await api(mode === 'start' ? 'start-all' : 'stop-all', { workspaceId })
          const started = Array.isArray(data.started) ? data.started : []
          const stopped = Array.isArray(data.stopped) ? data.stopped : []
          const skipped = Array.isArray(data.skipped) ? data.skipped : []
          const failed = Array.isArray(data.failed) ? data.failed : []
          const parts = []
          if (mode === 'start') {
            if (started.length > 0) parts.push(t('bulkStartedLabel') + ' ' + started.length)
            if (skipped.length > 0) parts.push(t('bulkSkippedLabel') + ' ' + skipped.length)
          } else if (stopped.length > 0) {
            parts.push(t('bulkStoppedLabel') + ' ' + stopped.length)
          }
          if (failed.length > 0) {
            parts.push(t('bulkFailedLabel') + ' ' + failed.length + '：'
              + failed.map(item => item.name + '（' + errorText(t, item) + '）').join('、'))
          }
          if (parts.length === 0) parts.push(mode === 'start' ? t('bulkEmptyStart') : t('bulkEmptyStop'))
          setNotice({ kind: failed.length > 0 ? 'warn' : 'ok', text: parts.join(' · ') })
        } catch (failure) {
          setError(errorText(t, failure))
        } finally {
          setBulk('')
          void refresh()
        }
      }

      const savePort = async (project, port) => {
        await api('update', { id: project.id, port })
        await refresh()
      }

      const workspaces = frame === null ? [] : frame.workspaces
      const currentWorkspace = workspaces.find(item => item.id === workspaceId)
      const projects = frame === null
        ? []
        : frame.projects.filter(project => project.workspaceId === workspaceId)
      const processes = frame === null ? {} : frame.processes
      const anyBusy = Object.keys(busy).some(id => busy[id] === true)
      const banner = error !== '' ? error : connectionError
      const activeCount = projects.reduce((count, project) => {
        const status = processes[project.id] === undefined ? '' : processes[project.id].status
        return count + (status === 'running' || status === 'starting' || status === 'stopping' ? 1 : 0)
      }, 0)

      return h(React.Fragment, null,
        h('style', { key: 'dl-styles' }, CSS),
        h('div', { className: 'dl-page' },
        h('div', { className: 'dl-scroll' },
          h('div', { className: 'dl-content' },
            h('header', { className: 'dl-head' },
              h('div', null,
                h('h1', null, t('title')),
                h('p', { className: 'dl-sub' }, t('subtitle')),
              ),
              h('div', { className: 'dl-head-actions' },
                h('button', { className: 'dl-btn', onClick: () => { void refresh() } }, t('refresh')),
                h('button', {
                  className: 'dl-btn dl-btn-primary',
                  disabled: currentWorkspace === undefined,
                  onClick: () => setAddOpen(true),
                }, t('add')),
              ),
            ),
            banner !== '' ? h('div', { className: 'dl-alert' },
              h('span', null, banner),
              h('button', {
                className: 'dl-btn dl-btn-link',
                onClick: () => { setError(''); setConnectionError('') },
              }, '✕'),
            ) : null,
            frame !== null && frame.warning ? h('div', { className: 'dl-alert dl-alert-note' }, frame.warning) : null,
            workspaces.length === 0
              ? h('div', { className: 'dl-empty' }, t('emptyWorkspaces'))
              : h('nav', { className: 'dl-tabs', 'aria-label': t('title') },
                workspaces.map(workspace => h('button', {
                  key: workspace.id,
                  className: 'dl-tab',
                  'data-active': workspace.id === workspaceId,
                  onClick: () => selectWorkspace(workspace.id),
                  title: workspace.path,
                },
                  h('span', null, workspace.title),
                  workspace.exists ? null : h('span', { className: 'dl-chip' }, t('workspaceMissing')),
                )),
              ),
            currentWorkspace !== undefined
              ? h(React.Fragment, null,
                projects.length === 0
                  ? h('div', { className: 'dl-empty' }, t('emptyProjects'))
                  : h(React.Fragment, null,
                    h('div', { className: 'dl-bulk' },
                      h('span', { className: 'dl-bulk-sum' },
                        projects.length + ' ' + t('sumProjects'),
                        activeCount > 0 ? ' · ' + activeCount + ' ' + t('sumRunning') : null,
                      ),
                      h('div', { className: 'dl-bulk-actions' },
                        h('button', {
                          className: 'dl-btn',
                          disabled: bulk !== '' || anyBusy || activeCount === projects.length,
                          title: t('startAllHint'),
                          onClick: () => { void runBulk('start') },
                        }, bulk === 'start' ? t('bulkStarting') : t('startAll')),
                        h('button', {
                          className: 'dl-btn',
                          disabled: bulk !== '' || anyBusy || activeCount === 0,
                          title: t('stopAllHint'),
                          onClick: () => { void runBulk('stop') },
                        }, bulk === 'stop' ? t('bulkStopping') : t('stopAll')),
                      ),
                    ),
                    notice !== null
                      ? h('div', {
                        className: 'dl-alert' + (notice.kind === 'ok' ? ' dl-alert-note' : ''),
                        role: notice.kind === 'ok' ? 'status' : 'alert',
                      },
                        h('span', null, notice.text),
                        h('button', { className: 'dl-btn dl-btn-link', onClick: () => setNotice(null) }, '✕'),
                      )
                      : null,
                    h('div', null, projects.map(project => h(ProjectRow, {
                      key: project.id,
                      project,
                      process: processes[project.id],
                      t,
                      busy: bulk !== '' || busy[project.id] === true,
                      onStart: start,
                      onStop: stop,
                      onRestart: restart,
                      onRemove: remove,
                      onSavePort: savePort,
                      onEdit: setEditing,
                    }))),
                  ),
              )
              : null,
            h('p', { className: 'dl-hint' }, t('portHint') + ' ' + t('consoleHint')),
          ),
        ),
        addOpen && currentWorkspace !== undefined
          ? h(AddDialog, {
            workspace: currentWorkspace,
            t,
            onClose: () => setAddOpen(false),
            onAdded: () => { void refresh() },
          })
          : null,
        editing !== null
          ? h(EditDialog, {
            project: editing,
            t,
            onClose: () => setEditing(null),
            onSaved: () => { void refresh() },
          })
          : null,
        portPrompt !== null
          ? h(PortBusyDialog, {
            prompt: portPrompt,
            t,
            onCancel: () => setPortPrompt(null),
            onConfirm: () => { void killAndStart() },
          })
          : null,
      ))
    }

    return {
      name: 'dsh-dev-launcher',
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-dev-launcher: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, LauncherPage))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 12,
          locale: NS,
          label: () => t('panel'),
        }, PanelIcon))
      },
    }
  },
})
