/**
 * dsh-dev-launcher host: the project store.
 *
 * One small JSON document under `$DSH_HOME/dev-launcher/projects.json` holds
 * the launch entries. It never holds console output: logs live in memory on the
 * ProcessManager and are shown by the panel, not written to disk.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { LauncherError, messageOf } from './core.js'

/**
 * Directory the plugin owns inside the Harness home.
 * @returns {string}
 */
export function dataDirectory() {
  const home = process.env.DSH_HOME && process.env.DSH_HOME.trim() !== ''
    ? process.env.DSH_HOME.trim()
    : path.join(os.homedir(), '.dsh')
  return path.join(home, 'dev-launcher')
}

/**
 * Normalize one stored entry, dropping whatever a hand-edited file got wrong.
 * @param {unknown} raw - parsed entry.
 * @returns {object | null}
 */
function normalizeProject(raw) {
  if (raw === null || typeof raw !== 'object') return null
  const entry = /** @type {Record<string, any>} */ (raw)
  if (typeof entry.id !== 'string' || entry.id === '') return null
  if (typeof entry.dir !== 'string' || !path.isAbsolute(entry.dir)) return null
  return {
    id: entry.id,
    workspaceId: typeof entry.workspaceId === 'string' ? entry.workspaceId : '',
    root: typeof entry.root === 'string' ? entry.root : '',
    dir: path.resolve(entry.dir),
    rel: typeof entry.rel === 'string' ? entry.rel : '',
    name: typeof entry.name === 'string' && entry.name !== '' ? entry.name : path.basename(entry.dir),
    script: typeof entry.script === 'string' ? entry.script : '',
    command: typeof entry.command === 'string' && entry.command.trim() !== '' ? entry.command : 'npm run dev',
    port: Number.isInteger(entry.port) && entry.port >= 1 && entry.port <= 65535 ? entry.port : null,
    url: typeof entry.url === 'string' ? entry.url : '',
    createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : new Date().toISOString(),
  }
}

export class ProjectStore {
  /**
   * @param {string} [filePath] - override for tests.
   */
  constructor(filePath = path.join(dataDirectory(), 'projects.json')) {
    this.filePath = filePath
    this.projects = []
    this.loaded = null
    this.warning = null
  }

  /** Read the document once; a corrupt file is preserved, never overwritten silently. */
  async load() {
    if (this.loaded !== null) return this.loaded
    this.loaded = (async () => {
      let text = ''
      try {
        text = await readFile(this.filePath, 'utf8')
      } catch (error) {
        if (error && error.code === 'ENOENT') {
          this.projects = []
          return this.projects
        }
        throw new LauncherError('store-unreadable', '无法读取启动项配置：' + messageOf(error), 500)
      }
      try {
        const parsed = JSON.parse(text)
        const list = Array.isArray(parsed) ? parsed : parsed?.projects
        this.projects = Array.isArray(list) ? list.map(normalizeProject).filter(Boolean) : []
      } catch (error) {
        const backup = this.filePath + '.broken-' + Date.now()
        try { await rename(this.filePath, backup) } catch { /* keep the original in place */ }
        this.warning = '启动项配置无法解析，已重置；原文件保留为 ' + path.basename(backup)
        this.projects = []
      }
      return this.projects
    })()
    return this.loaded
  }

  /** @returns {Promise<object[]>} */
  async list() {
    await this.load()
    return this.projects
  }

  /** @param {string} id */
  async find(id) {
    const projects = await this.list()
    return projects.find(project => project.id === id)
  }

  async persist() {
    await mkdir(path.dirname(this.filePath), { recursive: true })
    const body = JSON.stringify({ version: 1, projects: this.projects }, null, 2) + '\n'
    const temp = this.filePath + '.tmp-' + process.pid
    await writeFile(temp, body, 'utf8')
    await rename(temp, this.filePath)
  }

  /** @param {object} project */
  async add(project) {
    const projects = await this.list()
    projects.push(project)
    await this.persist()
    return project
  }

  /**
   * Patch one entry in place.
   * @param {string} id - project id.
   * @param {Record<string, unknown>} patch - fields to replace.
   * @returns {Promise<object>}
   */
  async update(id, patch) {
    const project = await this.find(id)
    if (project === undefined) throw new LauncherError('not-found', '启动项不存在', 404)
    Object.assign(project, patch)
    await this.persist()
    return project
  }

  /** @param {string} id */
  async remove(id) {
    await this.load()
    const before = this.projects.length
    this.projects = this.projects.filter(project => project.id !== id)
    if (this.projects.length === before) throw new LauncherError('not-found', '启动项不存在', 404)
    await this.persist()
  }
}
