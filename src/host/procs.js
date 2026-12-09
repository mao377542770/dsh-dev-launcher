/**
 * dsh-dev-launcher host: managed dev-server processes.
 *
 * One spawned shell per launch entry, a bounded in-memory console ring, and a
 * whole-process-tree stop. Nothing is written to disk: the panel reads the ring
 * through the API and renders it.
 */
import { spawn } from 'node:child_process'
import { LauncherError } from './core.js'
import { portInUse, portOwners, releasePort } from './ports.js'

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g

/** Statuses that still own a live child process. */
const ACTIVE = new Set(['starting', 'running', 'stopping'])

/**
 * End a process and every child it spawned.
 * @param {number} pid - process id of the launched shell.
 * @returns {Promise<void>}
 */
async function killTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return
  if (process.platform === 'win32') {
    await new Promise((resolve) => {
      const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      killer.once('exit', () => resolve())
      killer.once('error', () => resolve())
    })
    return
  }
  try {
    process.kill(-pid, 'SIGTERM')
  } catch {
    try { process.kill(pid, 'SIGTERM') } catch { /* already gone */ }
  }
}

export class ProcessManager {
  /**
   * @param {{ maxLogLines: number }} options
   */
  constructor({ maxLogLines = 600 } = {}) {
    this.maxLogLines = maxLogLines
    this.entries = new Map()
  }

  /**
   * @param {string} id - project id.
   * @returns {object | undefined}
   */
  get(id) {
    return this.entries.get(id)
  }

  /**
   * Whether the entry still owns a child process.
   * @param {object | undefined} entry
   * @returns {boolean}
   */
  isActive(entry) {
    return entry !== undefined && ACTIVE.has(entry.status)
  }

  /** Serializable state for every known project. */
  snapshot() {
    const output = {}
    for (const [id, entry] of this.entries) {
      output[id] = {
        status: entry.status,
        pid: entry.pid,
        command: entry.command,
        port: entry.port,
        startedAt: entry.startedAt,
        endedAt: entry.endedAt,
        exitCode: entry.exitCode,
        signal: entry.signal,
        lineCount: entry.lines.length,
      }
    }
    return output
  }

  /**
   * Append one line to the entry's console ring.
   * @param {object} entry
   * @param {'out' | 'err' | 'sys'} stream
   * @param {string} text
   */
  line(entry, stream, text) {
    entry.seq += 1
    entry.lines.push({ seq: entry.seq, stream, text, at: new Date().toISOString() })
    const overflow = entry.lines.length - this.maxLogLines
    if (overflow > 0) entry.lines.splice(0, overflow)
  }

  /**
   * Feed one stream chunk through the line splitter.
   * @param {object} entry
   * @param {'out' | 'err'} stream
   * @param {Buffer} chunk
   */
  feed(entry, stream, chunk) {
    const text = chunk.toString('utf8').replace(ANSI, '')
    entry.buffers[stream] += text
    const parts = entry.buffers[stream].split('\n')
    entry.buffers[stream] = parts.pop() ?? ''
    for (const part of parts) this.line(entry, stream, part.replace(/\r$/, ''))
    // A tool that writes progress without newlines must not grow the buffer forever.
    if (entry.buffers[stream].length > 8000) {
      this.line(entry, stream, entry.buffers[stream])
      entry.buffers[stream] = ''
    }
  }

  /**
   * Make one project's port bindable again.
   *
   * Without `force` a live listener becomes a `port-in-use` error carrying the
   * owner list, so the panel can ask before ending anything. With `force`, a
   * dev server this manager already owns on that port is stopped cleanly first;
   * any remaining listener is then ended and the port has to come back free.
   * @param {{ id: string, name: string, port: number }} project
   * @param {boolean} force - whether the user allowed ending the listener.
   * @returns {Promise<void>}
   */
  async ensurePortFree(project, force) {
    if (!(await portInUse(project.port))) return
    if (!force) {
      const owners = await portOwners(project.port)
      const ownerText = owners.length === 0
        ? ''
        : '（' + owners.map(owner => (owner.name === '' ? 'PID ' + owner.pid : owner.name + ' PID ' + owner.pid)).join('、') + '）'
      throw new LauncherError(
        'port-in-use',
        '端口 ' + project.port + ' 已被占用' + ownerText + '，请换一个端口或先停止占用它的程序',
        409,
        { port: project.port, owners },
      )
    }
    for (const entry of [...this.entries.values()]) {
      if (entry.id !== project.id && this.isActive(entry) && entry.port === project.port) {
        await this.stop(entry.id)
      }
    }
    if (!(await portInUse(project.port))) return
    const owners = await portOwners(project.port)
    if (owners.length === 0) {
      throw new LauncherError(
        'port-busy',
        '端口 ' + project.port + ' 被占用，但无法识别占用进程，请手动处理。',
        409,
        { port: project.port },
      )
    }
    await releasePort(project.port, owners)
  }

  /**
   * Start one project.
   * @param {object} project - stored launch entry.
   * @param {{ force?: boolean }} [options] - `force` ends the process listening on the port first.
   * @returns {Promise<object>} the entry summary.
   */
  async start(project, { force = false } = {}) {
    const existing = this.entries.get(project.id)
    if (this.isActive(existing)) throw new LauncherError('already-running', '该项目已经在运行')

    let command = project.command
    if (command.includes('{port}')) {
      if (project.port === null) throw new LauncherError('port-required', '命令里使用了 {port}，请先填写端口')
      command = command.split('{port}').join(String(project.port))
    }
    if (project.port !== null) {
      await this.ensurePortFree(project, force)
    }

    const env = { ...process.env }
    if (project.port !== null) {
      env.PORT = String(project.port)
      env.VITE_PORT = String(project.port)
    }

    const entry = {
      id: project.id,
      name: project.name,
      dir: project.dir,
      command,
      port: project.port,
      status: 'starting',
      pid: null,
      startedAt: new Date().toISOString(),
      endedAt: null,
      exitCode: null,
      signal: null,
      lines: [],
      seq: 0,
      buffers: { out: '', err: '' },
      child: null,
      resolveExit: null,
      exited: null,
    }
    entry.exited = new Promise((resolve) => { entry.resolveExit = resolve })
    this.entries.set(project.id, entry)
    this.line(entry, 'sys', '$ ' + command)
    this.line(entry, 'sys', 'cwd ' + project.dir + (project.port !== null ? '  ·  PORT=' + project.port : ''))

    let child
    try {
      child = spawn(command, {
        cwd: project.dir,
        env,
        shell: true,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      entry.status = 'failed'
      entry.endedAt = new Date().toISOString()
      this.line(entry, 'err', '启动失败：' + (error instanceof Error ? error.message : String(error)))
      entry.resolveExit?.()
      throw new LauncherError('spawn-failed', '无法启动命令：' + (error instanceof Error ? error.message : String(error)), 500)
    }

    entry.child = child
    entry.pid = child.pid ?? null
    entry.status = 'running'

    child.stdout?.on('data', (chunk) => this.feed(entry, 'out', chunk))
    child.stderr?.on('data', (chunk) => this.feed(entry, 'err', chunk))
    child.once('error', (error) => {
      this.line(entry, 'err', '进程错误：' + (error instanceof Error ? error.message : String(error)))
    })
    child.once('exit', (code, signal) => {
      entry.exitCode = code
      entry.signal = signal
      entry.endedAt = new Date().toISOString()
      if (entry.status !== 'stopping') entry.status = code === 0 ? 'stopped' : 'failed'
      else entry.status = 'stopped'
      this.line(entry, 'sys', code === null
        ? '进程已退出' + (signal !== null ? '（信号 ' + signal + '）' : '')
        : '进程已退出，退出码 ' + code)
      entry.resolveExit?.()
    })

    return this.summary(entry)
  }

  /**
   * Start several projects one after another. A project that is already active
   * is skipped, and one project's failure never aborts the rest: the caller gets
   * a per-project outcome so the panel can show a single summary line.
   * @param {object[]} projects - stored launch entries, in start order.
   * @returns {Promise<{ started: string[], skipped: string[], failed: Array<{ id: string, name: string, code: string, message: string }> }>}
   */
  async startMany(projects) {
    const started = []
    const skipped = []
    const failed = []
    for (const project of projects) {
      if (this.isActive(this.entries.get(project.id))) {
        skipped.push(project.id)
        continue
      }
      try {
        await this.start(project)
        started.push(project.id)
      } catch (error) {
        failed.push({
          id: project.id,
          name: project.name,
          code: error instanceof LauncherError ? error.code : 'start-failed',
          message: error instanceof Error ? error.message : String(error),
        })
      }
    }
    return { started, skipped, failed }
  }

  /**
   * Stop every active project among `projects`. Stops run in parallel so one
   * slow shutdown cannot hold the others; a timeout is reported per project.
   * @param {object[]} projects - stored launch entries to consider.
   * @returns {Promise<{ stopped: string[], failed: Array<{ id: string, name: string, message: string }> }>}
   */
  async stopMany(projects) {
    const targets = projects.filter(project => this.isActive(this.entries.get(project.id)))
    const stopped = []
    const failed = []
    await Promise.all(targets.map(async (project) => {
      try {
        const summary = await this.stop(project.id)
        if (summary.status === 'failed') failed.push({ id: project.id, name: project.name, message: '停止超时，进程可能仍在运行' })
        else stopped.push(project.id)
      } catch (error) {
        failed.push({
          id: project.id,
          name: project.name,
          message: error instanceof Error ? error.message : String(error),
        })
      }
    }))
    return { stopped, failed }
  }

  /**
   * Stop one project and wait until its process tree is gone.
   * @param {string} id - project id.
   * @returns {Promise<object>} the settled entry summary.
   */
  async stop(id) {
    const entry = this.entries.get(id)
    if (entry === undefined) return { status: 'stopped' }
    if (!this.isActive(entry)) return this.summary(entry)
    entry.status = 'stopping'
    this.line(entry, 'sys', '正在停止进程…')
    await killTree(entry.pid)
    const settled = await Promise.race([
      entry.exited.then(() => true),
      new Promise((resolve) => setTimeout(() => resolve(false), 6000)),
    ])
    if (!settled) {
      entry.status = 'failed'
      entry.endedAt = new Date().toISOString()
      this.line(entry, 'err', '停止超时：进程可能仍在运行，可再次点击停止')
    }
    return this.summary(entry)
  }

  /**
   * Restart one project with its current stored settings.
   * @param {object} project - stored launch entry.
   * @returns {Promise<object>}
   */
  async restart(project) {
    await this.stop(project.id)
    return this.start(project)
  }

  /**
   * Read console lines after a sequence number.
   * @param {string} id - project id.
   * @param {number} from - last seen sequence (exclusive); 0 reads from the start.
   * @returns {{ lines: object[], next: number, status: string }}
   */
  logs(id, from = 0) {
    const entry = this.entries.get(id)
    if (entry === undefined) return { lines: [], next: 0, status: 'idle' }
    const lines = entry.lines.filter(line => line.seq > from)
    return { lines, next: entry.seq, status: entry.status }
  }

  /**
   * @param {object} entry
   * @returns {object}
   */
  summary(entry) {
    return {
      status: entry.status,
      pid: entry.pid,
      command: entry.command,
      port: entry.port,
      startedAt: entry.startedAt,
      endedAt: entry.endedAt,
      exitCode: entry.exitCode,
      signal: entry.signal,
      lineCount: entry.lines.length,
    }
  }

  /** Kill every child this manager still owns (plugin unload / app exit). */
  disposeAll() {
    for (const entry of this.entries.values()) {
      if (this.isActive(entry)) {
        void killTree(entry.pid)
      }
    }
  }
}
