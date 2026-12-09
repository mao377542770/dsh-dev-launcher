/**
 * dsh-dev-launcher host: POST /dsh-dev-launcher/api/<method>.
 *
 * Every response is `{ ok: true, data }` or `{ ok: false, error: { code, message } }`.
 * Trust fence: loopback or same-origin only, the same rule the other local
 * plugin routes use, so a stray cross-site POST cannot start a shell command.
 */
import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { LauncherError, isInside, messageOf, optionalPort, requireDirectory, requireId } from './core.js'
import { scanWorkspace } from './scan.js'
import { findWorkspace, listWorkspaces } from './workspaces.js'

export const ROUTE_PREFIX = '/dsh-dev-launcher/api'

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {string} name
 * @returns {string | undefined}
 */
function headerOf(req, name) {
  const value = req.headers[name]
  return Array.isArray(value) ? value[0] : value
}

/**
 * Normalize an authority ("host[:port]" or an absolute URL) to "hostname:port".
 * @param {string | undefined} value
 * @param {string} fallbackProtocol
 * @returns {string}
 */
function authorityKey(value, fallbackProtocol) {
  const text = String(value ?? '').trim()
  if (text === '') return ''
  let hostname = text
  let port = ''
  let protocol = fallbackProtocol
  if (text.includes('://')) {
    let parsed = null
    try { parsed = new URL(text) } catch { parsed = null }
    if (parsed === null) return ''
    hostname = parsed.hostname
    port = parsed.port
    protocol = parsed.protocol
  } else {
    const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(text)
    if (bracketed !== null) {
      hostname = bracketed[1]
      port = bracketed[2] ?? ''
    } else {
      const plain = /^([^:]+)(?::(\d+))?$/.exec(text)
      if (plain === null) return ''
      hostname = plain[1]
      port = plain[2] ?? ''
    }
  }
  if (hostname === '') return ''
  if (port === '') port = protocol === 'https:' ? '443' : '80'
  return hostname.toLowerCase() + ':' + port
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @returns {boolean}
 */
function isTrusted(req) {
  const host = headerOf(req, 'host')
  if (host === undefined || host === '') return false
  const hostname = host.replace(/^\[/, '').replace(/\]:\d+$/, '').replace(/:\d+$/, '')
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '0.0.0.0') return true
  if (/^127\./.test(hostname)) return true
  const site = headerOf(req, 'sec-fetch-site')
  if (site === 'same-origin' || site === 'same-site') return true
  const hostKey = authorityKey(host, 'http:')
  if (hostKey === '') return false
  const candidates = new Set([hostKey])
  if (/:\d+$/.test(host.trim()) !== true) candidates.add(authorityKey(host, 'https:'))
  const matches = (value) => {
    const key = authorityKey(value, 'http:')
    return key !== '' && candidates.has(key)
  }
  return matches(headerOf(req, 'origin')) || matches(headerOf(req, 'referer'))
}

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 */
function sendJson(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {number} [limit]
 * @returns {Promise<Record<string, unknown>>}
 */
function readJsonBody(req, limit = 1 << 20) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new LauncherError('too-large', '请求内容过大', 413))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (raw.trim() === '') return resolve({})
      try {
        const parsed = JSON.parse(raw)
        resolve(parsed !== null && typeof parsed === 'object' ? parsed : {})
      } catch {
        reject(new LauncherError('bad-json', '请求内容不是合法的 JSON', 400))
      }
    })
    req.on('error', (error) => reject(new LauncherError('transport', messageOf(error), 500)))
  })
}

/**
 * Directory existence for the workspace tabs.
 * @param {string} dir
 * @returns {Promise<boolean>}
 */
async function directoryExists(dir) {
  try {
    return (await stat(dir)).isDirectory()
  } catch {
    return false
  }
}

/**
 * Projects a bulk call applies to: explicit ids first, then one workspace, then
 * every stored entry. Unknown ids are dropped silently; the panel only sends
 * ids it rendered from the same store.
 * @param {import('./store.js').ProjectStore} store
 * @param {{ ids?: unknown, workspaceId?: unknown }} payload
 * @returns {Promise<object[]>}
 */
async function pickProjects(store, payload) {
  const projects = await store.list()
  if (Array.isArray(payload.ids) && payload.ids.length > 0) {
    const wanted = new Set(payload.ids.filter(id => typeof id === 'string'))
    return projects.filter(project => wanted.has(project.id))
  }
  if (typeof payload.workspaceId === 'string' && payload.workspaceId !== '') {
    return projects.filter(project => project.workspaceId === payload.workspaceId)
  }
  return projects
}

const METHODS = {
  /**
   * Everything the panel needs to render one frame.
   * @param {{ ctx: any, store: any, manager: any, settings: any }} deps
   */
  async state({ ctx, store, manager, settings }) {
    const workspaces = await Promise.all(listWorkspaces(ctx).map(async (workspace) => ({
      ...workspace,
      exists: await directoryExists(workspace.path),
    })))
    const projects = (await store.list()).map(project => ({ ...project }))
    return {
      workspaces,
      projects,
      processes: manager.snapshot(),
      warning: store.warning ?? null,
      settings,
    }
  },

  /**
   * Scan one workspace for runnable package.json projects.
   * @param {{ ctx: any, settings: any }} deps
   * @param {{ workspaceId?: string }} payload
   */
  async scan({ ctx, settings }, payload) {
    const workspace = findWorkspace(ctx, payload.workspaceId)
    const result = await scanWorkspace(workspace.path, settings)
    return { ...result, workspace }
  },

  /**
   * Persist one launch entry that came from a scan candidate.
   * @param {{ ctx: any, store: any }} deps
   */
  async add({ ctx, store }, payload) {
    const workspace = findWorkspace(ctx, payload.workspaceId)
    const dir = requireDirectory(payload.dir, '项目目录')
    if (!isInside(workspace.path, dir)) throw new LauncherError('outside-workspace', '项目目录必须位于该工作区内')
    const script = typeof payload.script === 'string' ? payload.script.trim() : ''
    if (script === '') throw new LauncherError('bad-request', '请选择一个启动脚本')
    const command = typeof payload.command === 'string' && payload.command.trim() !== ''
      ? payload.command.trim()
      : 'npm run ' + script
    const name = typeof payload.name === 'string' && payload.name.trim() !== '' ? payload.name.trim() : path.basename(dir)
    const port = optionalPort(payload.port)
    const project = {
      id: 'p_' + randomUUID().replace(/-/g, '').slice(0, 12),
      workspaceId: workspace.id,
      root: workspace.path,
      dir,
      rel: path.relative(workspace.path, dir) || '.',
      name,
      script,
      command,
      port,
      url: typeof payload.url === 'string' ? payload.url.trim() : '',
      createdAt: new Date().toISOString(),
    }
    return store.add(project)
  },

  /**
   * Patch the editable fields of one entry.
   * @param {{ store: any, manager: any }} deps
   */
  async update({ store, manager }, payload) {
    const id = requireId(payload.id, 'id')
    const project = await store.find(id)
    if (project === undefined) throw new LauncherError('not-found', '启动项不存在', 404)
    if (manager.isActive(manager.get(id))) throw new LauncherError('running', '请先停止该项目再修改配置', 409)
    const patch = {}
    if (payload.name !== undefined) {
      if (typeof payload.name !== 'string' || payload.name.trim() === '') throw new LauncherError('bad-request', '名称不能为空')
      patch.name = payload.name.trim()
    }
    if (payload.script !== undefined) {
      if (typeof payload.script !== 'string' || payload.script.trim() === '') throw new LauncherError('bad-request', '脚本不能为空')
      patch.script = payload.script.trim()
    }
    if (payload.command !== undefined) {
      if (typeof payload.command !== 'string' || payload.command.trim() === '') throw new LauncherError('bad-request', '命令不能为空')
      patch.command = payload.command.trim()
    }
    if (payload.port !== undefined) patch.port = optionalPort(payload.port)
    if (payload.url !== undefined) patch.url = typeof payload.url === 'string' ? payload.url.trim() : ''
    return store.update(id, patch)
  },

  /**
   * Stop (when running) and delete one entry.
   * @param {{ store: any, manager: any }} deps
   */
  async remove({ store, manager }, payload) {
    const id = requireId(payload.id, 'id')
    if (manager.isActive(manager.get(id))) await manager.stop(id)
    await store.remove(id)
    manager.entries.delete(id)
    return { id }
  },

  /**
   * Start one entry.
   * @param {{ store: any, manager: any }} deps
   */
  async start({ store, manager }, payload) {
    const id = requireId(payload.id, 'id')
    const project = await store.find(id)
    if (project === undefined) throw new LauncherError('not-found', '启动项不存在', 404)
    return manager.start(project, { force: payload.force === true })
  },

  /**
   * Stop one entry.
   * @param {{ manager: any }} deps
   */
  async stop({ manager }, payload) {
    const id = requireId(payload.id, 'id')
    return manager.stop(id)
  },

  /**
   * Start every entry in scope in one call.
   * @param {{ store: any, manager: any }} deps
   * @param {{ workspaceId?: string, ids?: string[] }} payload - scope; omitted means all entries.
   */
  async 'start-all'({ store, manager }, payload) {
    const projects = await pickProjects(store, payload)
    const result = await manager.startMany(projects)
    return { total: projects.length, ...result }
  },

  /**
   * Stop every running entry in scope in one call.
   * @param {{ store: any, manager: any }} deps
   * @param {{ workspaceId?: string, ids?: string[] }} payload - scope; omitted means all entries.
   */
  async 'stop-all'({ store, manager }, payload) {
    const projects = await pickProjects(store, payload)
    const result = await manager.stopMany(projects)
    return { total: projects.length, ...result }
  },

  /**
   * Restart one entry with its stored settings.
   * @param {{ store: any, manager: any }} deps
   */
  async restart({ store, manager }, payload) {
    const id = requireId(payload.id, 'id')
    const project = await store.find(id)
    if (project === undefined) throw new LauncherError('not-found', '启动项不存在', 404)
    return manager.restart(project)
  },

  /**
   * Console lines after a sequence number.
   * @param {{ manager: any }} deps
   */
  async logs({ manager }, payload) {
    const id = requireId(payload.id, 'id')
    const from = Number.isFinite(payload.from) ? Math.max(0, Math.trunc(payload.from)) : 0
    return manager.logs(id, from)
  },
}

/**
 * Build the Node request handler for the plugin's route prefix.
 * @param {{ ctx: any, store: any, manager: any, settings: any }} deps
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>}
 */
export function createHandler(deps) {
  return async function handle(req, res) {
    try {
      if (!isTrusted(req)) {
        sendJson(res, 403, { ok: false, error: { code: 'forbidden', message: '只接受本机或同源请求' } })
        return
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: { code: 'method-error', message: '只支持 POST' } })
        return
      }
      const pathname = new URL(req.url ?? '/', 'http://dsh.internal').pathname
      const method = pathname.startsWith(ROUTE_PREFIX + '/') ? pathname.slice(ROUTE_PREFIX.length + 1) : ''
      const handler = Object.prototype.hasOwnProperty.call(METHODS, method) ? METHODS[method] : undefined
      if (handler === undefined || method.includes('/')) {
        sendJson(res, 404, { ok: false, error: { code: 'not-found', message: '未知接口 ' + method } })
        return
      }
      const payload = await readJsonBody(req)
      const data = await handler(deps, payload)
      sendJson(res, 200, { ok: true, data })
    } catch (error) {
      if (error instanceof LauncherError) {
        const envelope = { code: error.code, message: error.message }
        if (error.details !== undefined) envelope.details = error.details
        sendJson(res, error.status, { ok: false, error: envelope })
        return
      }
      sendJson(res, 500, { ok: false, error: { code: 'internal', message: messageOf(error) } })
    }
  }
}
