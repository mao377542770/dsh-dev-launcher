/**
 * dsh-dev-launcher host: who is listening on a port, and how to free it.
 *
 * The panel only ever names a port, never a PID: this module re-discovers the
 * listeners at the moment of the kill, so a stale prompt cannot make the Host
 * end an unrelated process that reused the PID. Killing is limited to processes
 * that currently LISTEN on that exact port.
 */
import { execFile } from 'node:child_process'
import net from 'node:net'
import { LauncherError } from './core.js'

/** Listeners with these pids are never killed: the Host itself and OS kernel work. */
const PROTECTED_PIDS = new Set([process.pid, 0, 4])

/**
 * Whether something already listens on a local TCP port.
 * @param {number} port - 1–65535.
 * @param {number} [timeoutMs] - connection attempt budget.
 * @returns {Promise<boolean>}
 */
export function portInUse(port, timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port })
    let settled = false
    const finish = (busy) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(busy)
    }
    socket.setTimeout(timeoutMs, () => finish(false))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

/**
 * Run one system command without throwing; callers decide what a failure means.
 * @param {string} command
 * @param {string[]} args
 * @param {number} [timeoutMs]
 * @returns {Promise<{ ok: boolean, stdout: string }>}
 */
function run(command, args, timeoutMs = 5000) {
  return new Promise((resolve) => {
    execFile(command, args, { windowsHide: true, timeout: timeoutMs, maxBuffer: 4 << 20 }, (error, stdout) => {
      resolve({ ok: error === null, stdout: typeof stdout === 'string' ? stdout : '' })
    })
  })
}

/** @param {number} ms */
function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * PIDs currently LISTENING on one port, for the current platform.
 * @param {number} port
 * @returns {Promise<number[]>}
 */
async function listenerPids(port) {
  return process.platform === 'win32' ? windowsListenerPids(port) : unixListenerPids(port)
}

/**
 * Parse `netstat -ano -p TCP`. The columns are
 * `TCP  <local>  <foreign>  <state>  <pid>`, and a listening socket's foreign
 * address is always the wildcard `0.0.0.0:0` or `[::]:0` — matching that
 * avoids depending on the state word, which differs between locales.
 * @param {number} port
 * @returns {Promise<number[]>}
 */
async function windowsListenerPids(port) {
  const { stdout } = await run('netstat', ['-ano', '-p', 'TCP'])
  const suffix = ':' + port
  const pids = new Set()
  for (const line of stdout.split(/\r?\n/)) {
    const tokens = line.trim().split(/\s+/)
    if (tokens.length < 5) continue
    if (tokens[0].toUpperCase() !== 'TCP') continue
    if (!tokens[1].endsWith(suffix)) continue
    const foreign = tokens[2]
    const listening = foreign === '0.0.0.0:0' || foreign === '[::]:0' || /LISTENING/i.test(tokens[3] ?? '')
    if (!listening) continue
    const pid = Number.parseInt(tokens[tokens.length - 1], 10)
    if (Number.isInteger(pid) && pid > 0) pids.add(pid)
  }
  return [...pids]
}

/**
 * Parse `lsof` when available, then `ss`, then netstat, so the check works on
 * macOS, common Linux images, and minimal containers.
 * @param {number} port
 * @returns {Promise<number[]>}
 */
async function unixListenerPids(port) {
  const lsof = await run('lsof', ['-nP', '-iTCP:' + port, '-sTCP:LISTEN', '-t'])
  if (lsof.ok && lsof.stdout.trim() !== '') {
    return lsof.stdout.split(/\s+/)
      .map(value => Number.parseInt(value, 10))
      .filter(pid => Number.isInteger(pid) && pid > 0)
  }
  const ss = await run('ss', ['-ltnp'])
  if (ss.ok) {
    const suffix = ':' + port
    const pids = new Set()
    for (const line of ss.stdout.split(/\r?\n/)) {
      if (!line.includes(suffix + ' ') && !line.endsWith(suffix)) continue
      for (const match of line.matchAll(/pid=(\d+)/g)) pids.add(Number.parseInt(match[1], 10))
    }
    if (pids.size > 0) return [...pids]
  }
  const netstat = await run('netstat', ['-ltnp'])
  const pids = new Set()
  if (netstat.ok) {
    const suffix = ':' + port
    for (const line of netstat.stdout.split(/\r?\n/)) {
      if (!line.includes(suffix)) continue
      const match = /(\d+)\//.exec(line)
      if (match !== null) pids.add(Number.parseInt(match[1], 10))
    }
  }
  return [...pids]
}

/**
 * Human name for a pid, used only to make the confirmation dialog readable.
 * @param {number} pid
 * @returns {Promise<string>}
 */
async function processName(pid) {
  if (process.platform === 'win32') {
    const { stdout } = await run('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'])
    const match = /^"([^"]+)"/.exec(stdout.trim())
    return match === null ? '' : match[1]
  }
  const { stdout } = await run('ps', ['-p', String(pid), '-o', 'comm='])
  return stdout.trim().split(/\r?\n/)[0] ?? ''
}

/**
 * Processes currently listening on a port, with names when they can be read.
 * @param {number} port
 * @returns {Promise<Array<{ pid: number, name: string }>>}
 */
export async function portOwners(port) {
  const pids = await listenerPids(port)
  const owners = []
  for (const pid of pids) owners.push({ pid, name: await processName(pid) })
  return owners
}

/**
 * End one process tree. Failure is not an error here: the caller waits for the
 * port and reports what it sees, which covers already-exited processes too.
 * @param {number} pid
 * @returns {Promise<void>}
 */
async function killPid(pid) {
  if (process.platform === 'win32') {
    await run('taskkill', ['/PID', String(pid), '/T', '/F'])
    return
  }
  try { process.kill(pid, 'SIGTERM') } catch { return }
  const deadline = Date.now() + 2000
  while (Date.now() < deadline) {
    try { process.kill(pid, 0) } catch { return }
    await delay(100)
  }
  try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ }
}

/**
 * Kill whatever currently listens on `port` and wait until the port accepts a
 * fresh bind. Protected pids (the Host itself, kernel work) are refused.
 * @param {number} port
 * @param {Array<{ pid: number, name: string }>} owners - freshly discovered listeners.
 * @returns {Promise<void>}
 */
export async function releasePort(port, owners) {
  const targets = owners.filter(owner => !PROTECTED_PIDS.has(owner.pid) && owner.pid > 0)
  const protectedOwners = owners.filter(owner => PROTECTED_PIDS.has(owner.pid))
  if (targets.length === 0) {
    throw new LauncherError(
      'port-kill-failed',
      '端口 ' + port + ' 由受保护的进程占用（PID ' + protectedOwners.map(owner => owner.pid).join('、') + '），不能结束。',
      409,
      { port },
    )
  }
  for (const owner of targets) await killPid(owner.pid)
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    if (!(await portInUse(port, 250))) return
    await delay(150)
  }
  throw new LauncherError('port-busy', '结束占用进程后端口 ' + port + ' 仍被占用，请手动处理。', 409, { port })
}
