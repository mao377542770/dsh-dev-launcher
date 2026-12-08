/**
 * dsh-dev-launcher host: workspace scanning.
 *
 * A "runnable" package is a directory holding a `package.json` with a
 * non-empty `scripts` object. The walk skips generated and dependency folders
 * and stays inside the workspace root.
 */
import { access, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

/** Folders that never hold a hand-written project worth launching. */
const SKIPPED = new Set([
  'node_modules', '.git', '.hg', '.svn', '.next', '.nuxt', '.output', '.svelte-kit', '.astro',
  'dist', 'build', 'out', 'coverage', '.nyc_output', 'target',
  '.turbo', '.cache', '.parcel-cache', '.gradle', '.idea', '.vscode', '.venv', 'venv',
  '__pycache__', 'vendor',
])

/** Script names that actually start a long-running dev server, preferred first. */
const PREFERRED_SCRIPTS = ['dev', 'start', 'serve', 'develop', 'preview', 'watch']

const LOCKFILES = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lockb', 'bun'],
  ['bun.lock', 'bun'],
  ['package-lock.json', 'npm'],
]

/**
 * @param {string} file - absolute path.
 * @returns {Promise<boolean>}
 */
async function exists(file) {
  try {
    await access(file)
    return true
  } catch {
    return false
  }
}

/**
 * Package manager for one project directory: an explicit `packageManager`
 * field wins, then the nearest lockfile, then npm.
 * @param {string} dir - project directory.
 * @param {Record<string, any>} pkg - parsed package.json.
 * @returns {Promise<'pnpm' | 'yarn' | 'npm' | 'bun'>}
 */
async function packageManagerOf(dir, pkg) {
  const declared = typeof pkg.packageManager === 'string' ? pkg.packageManager.split('@')[0] : ''
  if (['pnpm', 'yarn', 'npm', 'bun'].includes(declared)) return declared
  for (const [file, manager] of LOCKFILES) {
    if (await exists(path.join(dir, file))) return manager
  }
  return 'npm'
}

/**
 * Sort script names so a dev server script comes first.
 * @param {string[]} names - script names.
 * @returns {string[]}
 */
function sortScripts(names) {
  const rank = (name) => {
    const index = PREFERRED_SCRIPTS.indexOf(name)
    return index === -1 ? PREFERRED_SCRIPTS.length : index
  }
  return names.slice().sort((left, right) => rank(left) - rank(right) || left.localeCompare(right))
}

/**
 * Read one candidate; returns null when the package.json is absent or has no scripts.
 * @param {string} dir - absolute package directory.
 * @param {string} root - workspace root.
 * @param {{ scanDepth: number, maxCandidates: number }} settings
 * @returns {Promise<object | null>}
 */
async function readCandidate(dir, root, settings) {
  let text
  try {
    text = await readFile(path.join(dir, 'package.json'), 'utf8')
  } catch {
    return null
  }
  let pkg
  try {
    pkg = JSON.parse(text)
  } catch {
    return null
  }
  if (pkg === null || typeof pkg !== 'object') return null
  const rawScripts = pkg.scripts
  if (rawScripts === null || typeof rawScripts !== 'object') return null
  const names = Object.keys(rawScripts).filter(name => typeof rawScripts[name] === 'string')
  if (names.length === 0) return null
  const manager = await packageManagerOf(dir, pkg)
  const ordered = sortScripts(names)
  return {
    dir,
    rel: path.relative(root, dir) || '.',
    name: typeof pkg.name === 'string' && pkg.name !== '' ? pkg.name : path.basename(dir),
    version: typeof pkg.version === 'string' ? pkg.version : '',
    private: pkg.private === true,
    packageManager: manager,
    scripts: ordered.map(name => ({ name, command: manager + ' run ' + name })),
    depth: 0,
  }
}

/**
 * Walk one workspace root, collecting runnable packages.
 * @param {string} root - absolute workspace root.
 * @param {{ scanDepth: number, maxCandidates: number }} settings
 * @returns {Promise<{ root: string, exists: boolean, candidates: object[], truncated: boolean, error?: string }>}
 */
export async function scanWorkspace(root, settings) {
  const candidates = []
  let truncated = false
  if (!(await exists(root))) {
    return { root, exists: false, candidates, truncated, error: '工作区目录不存在' }
  }
  const walk = async (dir, depth) => {
    if (truncated) return
    if (candidates.length >= settings.maxCandidates) {
      truncated = true
      return
    }
    const candidate = await readCandidate(dir, root, settings)
    if (candidate !== null) {
      candidate.depth = depth
      candidates.push(candidate)
    }
    if (depth >= settings.scanDepth) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch (error) {
      return
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (entry.name.startsWith('.') || SKIPPED.has(entry.name)) continue
      await walk(path.join(dir, entry.name), depth + 1)
    }
  }
  await walk(root, 0)
  candidates.sort((left, right) => left.rel.localeCompare(right.rel))
  return { root, exists: true, candidates, truncated }
}
