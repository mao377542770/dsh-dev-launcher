/**
 * dsh-dev-launcher host: the model-facing `dev_launcher` tool.
 *
 * Same operations as the sidebar panel, one entry point: list the launch
 * entries and their process state, read a project's in-memory console, and
 * start/stop/restart it, or cycle a whole workspace with start-all / stop-all.
 * The tool result is rendered as plain text, so the console tail shows up in
 * the conversation exactly as the panel shows it.
 */
import path from 'node:path'
import { LauncherError, isInside } from './core.js'
import { listWorkspaces } from './workspaces.js'

const ACTIONS = ['list', 'logs', 'start', 'stop', 'restart', 'start-all', 'stop-all']

const STATUS_LABEL = {
  running: '运行中',
  starting: '启动中',
  stopping: '停止中',
  stopped: '已停止',
  failed: '启动失败',
  idle: '未启动',
}

/**
 * @param {string | undefined} status - ProcessManager status.
 * @returns {string}
 */
function statusLabel(status) {
  return STATUS_LABEL[status] ?? '未启动'
}

/**
 * Find one stored project by id, exact name, then a unique name/path substring.
 * @param {import('./store.js').ProjectStore} store
 * @param {string} key
 * @returns {Promise<object>}
 */
async function resolveProject(store, key) {
  const projects = await store.list()
  const trimmed = key.trim()
  const byId = projects.find(project => project.id === trimmed)
  if (byId !== undefined) return byId
  const lower = trimmed.toLowerCase()
  const exact = projects.filter(project => project.name.toLowerCase() === lower)
  if (exact.length === 1) return exact[0]
  if (exact.length > 1) {
    throw new LauncherError('ambiguous', '「' + trimmed + '」匹配到多个启动项：'
      + exact.map(project => project.name + ' (' + project.id + ')').join('、') + '，请用 id 指定')
  }
  const partial = projects.filter(project =>
    project.name.toLowerCase().includes(lower) || project.rel.toLowerCase().includes(lower))
  if (partial.length === 1) return partial[0]
  if (partial.length > 1) {
    throw new LauncherError('ambiguous', '「' + trimmed + '」匹配到多个启动项：'
      + partial.map(project => project.name + ' (' + project.id + ')').join('、') + '，请用 id 指定')
  }
  throw new LauncherError('not-found', '没有找到「' + trimmed + '」这个启动项；先用 action="list" 查看已有项目。')
}

/**
 * The projects of one registered workspace.
 * @param {object[]} projects - every stored entry.
 * @param {{ id: string, title: string }} workspace
 * @returns {{ projects: object[], label: string }}
 */
function scopeOf(projects, workspace) {
  return { projects: projects.filter(project => project.workspaceId === workspace.id), label: workspace.title }
}

/**
 * Projects a tool call applies to, resolved from the workspace key the model
 * sent: a workspace id, a title or directory name, or an absolute directory
 * path (the session's working directory usually qualifies). An empty key means
 * every workspace.
 * @param {{ ctx: any, store: any }} deps
 * @param {string} key - workspace selector.
 * @returns {Promise<{ projects: object[], label: string }>}
 */
async function resolveScope({ ctx, store }, key) {
  const projects = await store.list()
  const trimmed = key.trim()
  if (trimmed === '') return { projects, label: '' }

  const workspaces = listWorkspaces(ctx)
  const byId = workspaces.find(workspace => workspace.id === trimmed)
  if (byId !== undefined) return scopeOf(projects, byId)

  if (path.isAbsolute(trimmed)) {
    const target = path.resolve(trimmed)
    // The nearest registered workspace containing that directory wins, so a
    // subdirectory still cycles the whole workspace the panel would show.
    const containing = workspaces
      .filter(workspace => isInside(path.resolve(workspace.path), target))
      .sort((left, right) => right.path.length - left.path.length)
    if (containing.length > 0) return scopeOf(projects, containing[0])
    // A directory the registry does not know: fall back to the stored roots.
    const within = projects.filter((project) => {
      const root = path.resolve(project.root === '' ? project.dir : project.root)
      return isInside(target, root) || isInside(root, target)
    })
    if (within.length > 0) return { projects: within, label: path.basename(target) }
  }

  const lower = trimmed.toLowerCase()
  const named = workspaces.filter(workspace =>
    workspace.title.toLowerCase() === lower || path.basename(workspace.path).toLowerCase() === lower)
  if (named.length === 1) return scopeOf(projects, named[0])
  if (named.length > 1) {
    throw new LauncherError('ambiguous', '「' + trimmed + '」匹配到多个工作区：'
      + named.map(workspace => workspace.title + ' (' + workspace.id + ')，' + workspace.path).join('；')
      + '。请改用完整路径或工作区 id。')
  }

  // A stored workspace id whose registration is gone still scopes its projects.
  const stale = projects.filter(project => project.workspaceId === trimmed)
  if (stale.length > 0) return { projects: stale, label: trimmed }

  throw new LauncherError('workspace-missing', '没有匹配到工作区「' + trimmed + '」。'
    + (workspaces.length === 0
      ? '请改用启动项所在目录的绝对路径。'
      : '可用工作区：' + workspaces.map(workspace => workspace.title + ' (' + workspace.id + ')，' + workspace.path).join('；')))
}

/**
 * Workspace title per project, so same-named entries in different workspaces
 * can be told apart in `list`.
 * @param {any} ctx
 * @param {object[]} projects - the entries about to be listed.
 * @returns {{ labels: Map<string, string>, multiple: boolean }}
 */
function projectWorkspaces(ctx, projects) {
  const registered = new Map(listWorkspaces(ctx).map(workspace => [workspace.id, workspace.title]))
  const labels = new Map()
  for (const project of projects) {
    const label = registered.get(project.workspaceId)
    labels.set(project.id, label ?? path.basename(project.root === '' ? project.dir : project.root))
  }
  return { labels, multiple: new Set(labels.values()).size > 1 }
}

/**
 * One project's one-line summary.
 * @param {object} project - stored entry.
 * @param {object | undefined} process - manager summary.
 * @param {string} [workspaceLabel] - shown only when the list spans workspaces.
 * @returns {string}
 */
function describeProject(project, process, workspaceLabel = '') {
  const status = statusLabel(process?.status)
  const pid = process?.pid ? '（PID ' + process.pid + '）' : ''
  const port = project.port === null ? '未设置端口' : '端口 ' + project.port
  return '- ' + project.name + ' [' + project.id + ']\n'
    + '  ' + project.rel + ' · ' + project.command + ' · ' + port
    + (workspaceLabel === '' ? '' : ' · 工作区 ' + workspaceLabel) + '\n'
    + '  状态 ' + status + pid
}

/**
 * Project name for an id coming back from a bulk operation.
 * @param {object[]} projects - every stored entry.
 * @param {string} id - project id.
 * @returns {string}
 */
function nameOf(projects, id) {
  const found = projects.find(project => project.id === id)
  return found === undefined ? id : found.name
}

/**
 * Plain-text result of a bulk start or stop, one line per outcome group.
 * @param {'start-all' | 'stop-all'} action
 * @param {object[]} projects - the scoped entries, for names and the total.
 * @param {object} result - ProcessManager.startMany / stopMany output.
 * @param {number} activeBefore - how many were running before a stop-all.
 * @param {string} where - workspace title, or '' for every workspace.
 * @returns {string}
 */
function bulkText(action, projects, result, activeBefore, where) {
  const started = Array.isArray(result.started) ? result.started : []
  const stopped = Array.isArray(result.stopped) ? result.stopped : []
  const skipped = Array.isArray(result.skipped) ? result.skipped : []
  const failed = Array.isArray(result.failed) ? result.failed : []
  const names = (ids) => ids.map(id => nameOf(projects, id)).join('、')
  const failures = failed.map(item => item.name + '（' + item.message + '）').join('、')
  const scope = where === '' ? '全部工作区' : '工作区 ' + where

  if (action === 'start-all') {
    const lines = ['全部启动（' + scope + '）：共 ' + projects.length + ' 个启动项']
    if (started.length > 0) lines.push('已启动 ' + started.length + ' 个：' + names(started))
    if (skipped.length > 0) lines.push('已在运行，跳过 ' + skipped.length + ' 个：' + names(skipped))
    if (failed.length > 0) lines.push('启动失败 ' + failed.length + ' 个：' + failures)
    if (started.length === 0 && failed.length === 0) lines.push('所有启动项都已在运行。')
    lines.push('用 action="list" 查看状态，action="logs" 读取某个项目的控制台。')
    return lines.join('\n')
  }

  const lines = ['全部停止（' + scope + '）：共 ' + projects.length + ' 个启动项，' + activeBefore + ' 个在运行']
  if (stopped.length > 0) lines.push('已停止 ' + stopped.length + ' 个：' + names(stopped))
  if (failed.length > 0) lines.push('停止失败 ' + failed.length + ' 个：' + failures)
  lines.push(activeBefore === 0 ? '当前没有运行中的项目。' : '用 action="list" 确认最新状态。')
  return lines.join('\n')
}

/**
 * Build the `dev_launcher` tool for one plugin instance.
 * @param {{ ctx: any, store: import('./store.js').ProjectStore, manager: import('./procs.js').ProcessManager }} deps
 * @returns {object} a ToolDefinition (plain object, registered through ctx.tools).
 */
export function createDevLauncherTool({ ctx, store, manager }) {
  return {
    name: 'dev_launcher',
    description: '开发启动器侧边栏里的启动项：列出项目和运行状态、读取某个项目的控制台输出、启动/停止/重启单个项目，'
      + '或一键启停某个工作区的全部启动项。'
      + '大范围改动前——尤其涉及后端、数据库、配置或依赖时——先 stop-all 停掉当前工作区的 dev server，改完再 start-all：'
      + 'watcher 会随每次写文件反复重编译重启，既吃内存，也会重复调用后端和数据库。'
      + '控制台每个项目只保留最近约 600 行，保存在内存里，不写磁盘。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      properties: {
        action: {
          type: 'string',
          enum: ACTIONS,
          description: 'list 列出启动项；logs 读取控制台尾部；start / stop / restart 操作单个项目；'
            + 'start-all / stop-all 一键启停工作区（用 workspace 指定工作区，不传为全部工作区）。',
        },
        project: {
          type: 'string',
          description: '项目 id 或名称（logs / start / stop / restart 必填）。',
        },
        workspace: {
          type: 'string',
          description: '工作区 id、名称或目录路径（绝对路径最稳，通常就是当前工作目录）；'
            + 'list / start-all / stop-all 用它限定范围。不传表示全部工作区。',
        },
        force: {
          type: 'boolean',
          description: 'action=start 时是否先结束占用该端口的进程再启动；'
            + '仅在用户明确同意结束那个进程时设为 true。',
        },
        lines: {
          type: 'integer',
          description: 'action=logs 时返回的尾部行数，默认 120，最多 400。',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    /**
     * @param {{ action: string, project?: string, workspace?: string, force?: boolean, lines?: number }} args
     * @returns {Promise<{ text: string }>}
     */
    async execute(args) {
      const action = typeof args.action === 'string' ? args.action : ''
      if (!ACTIONS.includes(action)) {
        throw new LauncherError('bad-request', 'action 必须是 ' + ACTIONS.join(' / '))
      }
      const workspaceKey = typeof args.workspace === 'string' ? args.workspace.trim() : ''

      if (action === 'list') {
        const scope = await resolveScope({ ctx, store }, workspaceKey)
        if (scope.projects.length === 0) {
          return {
            text: scope.label === ''
              ? '开发启动器还没有启动项。在侧边栏面板里用「添加项目」扫描工作区并添加。'
              : '工作区「' + scope.label + '」下还没有启动项。在侧边栏面板里添加，或不传 workspace 查看全部。',
          }
        }
        const processes = manager.snapshot()
        const { labels, multiple } = projectWorkspaces(ctx, scope.projects)
        return {
          text: '开发启动器' + (scope.label === '' ? '' : ' · 工作区 ' + scope.label)
            + ' · ' + scope.projects.length + ' 个启动项\n'
            + scope.projects.map(project =>
              describeProject(project, processes[project.id], multiple ? labels.get(project.id) : '')).join('\n'),
        }
      }

      if (action === 'start-all' || action === 'stop-all') {
        const scope = await resolveScope({ ctx, store }, workspaceKey)
        if (scope.projects.length === 0) {
          return {
            text: scope.label === ''
              ? '开发启动器还没有启动项。在侧边栏面板里用「添加项目」扫描工作区并添加。'
              : '工作区「' + scope.label + '」下还没有启动项。先在侧边栏面板里扫描并添加项目。',
          }
        }
        if (action === 'start-all') {
          const result = await manager.startMany(scope.projects)
          return { text: bulkText('start-all', scope.projects, result, 0, scope.label) }
        }
        const activeBefore = scope.projects.filter(project => manager.isActive(manager.get(project.id))).length
        const result = await manager.stopMany(scope.projects)
        return { text: bulkText('stop-all', scope.projects, result, activeBefore, scope.label) }
      }

      const key = typeof args.project === 'string' ? args.project.trim() : ''
      if (key === '') throw new LauncherError('bad-request', 'action=' + action + ' 需要 project 参数；先用 action="list" 查看项目。')
      const project = await resolveProject(store, key)

      if (action === 'logs') {
        const entry = manager.get(project.id)
        if (entry === undefined) {
          return { text: project.name + ' 还没有启动过，没有控制台输出。用 action="start" 启动后再读取。' }
        }
        const all = manager.logs(project.id, 0)
        const requested = Number.isFinite(args.lines) ? Math.trunc(args.lines) : 120
        const limit = Math.min(400, Math.max(1, requested))
        const tail = all.lines.slice(-limit)
        // Bound the result twice: by line count and by characters, so a noisy
        // logger (a SQL trace, a bundler banner) cannot flood the conversation.
        const picked = []
        let used = 0
        let clipped = false
        for (let index = tail.length - 1; index >= 0; index -= 1) {
          const line = tail[index]
          const text = line.text.length > 2000 ? line.text.slice(0, 2000) + '…' : line.text
          if (picked.length > 0 && used + text.length > 12000) {
            clipped = true
            break
          }
          picked.unshift(line.stream === 'err' ? '[err] ' + text : line.stream === 'sys' ? '[sys] ' + text : text)
          used += text.length + 1
        }
        const header = project.name + ' [' + project.id + '] · ' + statusLabel(all.status)
          + (entry.pid ? ' · PID ' + entry.pid : '')
          + (project.port === null ? '' : ' · 端口 ' + project.port)
          + ' · ' + entry.command
        if (picked.length === 0) return { text: header + '\n（控制台还没有输出）' }
        const notes = []
        if (all.lines.length > picked.length) notes.push('共 ' + all.lines.length + ' 行，显示最后 ' + picked.length + ' 行')
        if (clipped) notes.push('内容过长，已按 12000 字符截断')
        return {
          text: header + '\n' + (notes.length > 0 ? '（' + notes.join('；') + '）\n' : '') + picked.join('\n'),
        }
      }

      if (action === 'start') {
        const summary = await manager.start(project, { force: args.force === true })
        return { text: '已启动 ' + project.name + (summary.pid ? '（PID ' + summary.pid + '）' : '')
          + (project.port === null ? '' : '，端口 ' + project.port) + '。用 action="logs" 读取控制台。' }
      }

      if (action === 'stop') {
        const summary = await manager.stop(project.id)
        const note = summary.status === 'failed' ? '（停止超时，进程可能仍在运行，可再试一次）' : ''
        return { text: '已请求停止 ' + project.name + '，当前状态：' + statusLabel(summary.status) + note + '。' }
      }

      const summary = await manager.restart(project)
      return { text: '已重启 ' + project.name + (summary.pid ? '（PID ' + summary.pid + '）' : '')
        + '，当前状态：' + statusLabel(summary.status) + '。用 action="logs" 读取控制台。' }
    },
  }
}
