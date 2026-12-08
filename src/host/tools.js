/**
 * dsh-dev-launcher host: the model-facing `dev_launcher` tool.
 *
 * Same operations as the sidebar panel, one entry point: list the launch
 * entries and their process state, read a project's in-memory console, and
 * start/stop/restart it. The tool result is rendered as plain text, so the
 * console tail shows up in the conversation exactly as the panel shows it.
 */
import { LauncherError } from './core.js'

const ACTIONS = ['list', 'logs', 'start', 'stop', 'restart']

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
 * One project's one-line summary.
 * @param {object} project - stored entry.
 * @param {object | undefined} process - manager summary.
 * @returns {string}
 */
function describeProject(project, process) {
  const status = statusLabel(process?.status)
  const pid = process?.pid ? '（PID ' + process.pid + '）' : ''
  const port = project.port === null ? '未设置端口' : '端口 ' + project.port
  return '- ' + project.name + ' [' + project.id + ']\n'
    + '  ' + project.rel + ' · ' + project.command + ' · ' + port + '\n'
    + '  状态 ' + status + pid
}

/**
 * Build the `dev_launcher` tool for one plugin instance.
 * @param {{ store: import('./store.js').ProjectStore, manager: import('./procs.js').ProcessManager }} deps
 * @returns {object} a ToolDefinition (plain object, registered through ctx.tools).
 */
export function createDevLauncherTool({ store, manager }) {
  return {
    name: 'dev_launcher',
    description: '开发启动器侧边栏里的启动项：列出项目和运行状态、读取某个项目的控制台输出、启动/停止/重启。'
      + '控制台每个项目只保留最近约 600 行，保存在内存里，不写磁盘。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      properties: {
        action: {
          type: 'string',
          enum: ACTIONS,
          description: 'list 列出启动项；logs 读取控制台尾部；start / stop / restart 操作进程。',
        },
        project: {
          type: 'string',
          description: '项目 id 或名称（logs / start / stop / restart 必填）。',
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
     * @param {{ action: string, project?: string, lines?: number }} args
     * @returns {Promise<{ text: string }>}
     */
    async execute(args) {
      const action = typeof args.action === 'string' ? args.action : ''
      if (!ACTIONS.includes(action)) {
        throw new LauncherError('bad-request', 'action 必须是 ' + ACTIONS.join(' / '))
      }
      const projects = await store.list()
      if (action === 'list') {
        if (projects.length === 0) {
          return { text: '开发启动器还没有启动项。在侧边栏面板里用「添加项目」扫描工作区并添加。' }
        }
        const processes = manager.snapshot()
        return {
          text: '开发启动器 · ' + projects.length + ' 个启动项\n'
            + projects.map(project => describeProject(project, processes[project.id])).join('\n'),
        }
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
        const summary = await manager.start(project)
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
