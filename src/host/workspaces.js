/**
 * dsh-dev-launcher host: workspace discovery.
 *
 * A workspace is a directory the panel shows as a tab: either a directory
 * registered in the Harness workspace registry, or — when the session's default
 * directory is not registered yet — that directory itself. Both the HTTP layer
 * and the model-facing tool resolve workspaces through this module so their
 * ids, titles and paths always agree.
 */
import path from 'node:path'
import { LauncherError } from './core.js'

/**
 * Directories shown as workspaces: the durable registry plus the session
 * default directory when it is not registered yet.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @returns {Array<{ id: string, title: string, path: string, synthetic?: boolean }>}
 */
export function listWorkspaces(ctx) {
  const output = []
  const seen = new Set()
  const registry = ctx.get('workspaceRegistry')
  let registered = []
  try {
    registered = typeof registry?.list === 'function' ? registry.list() : []
  } catch {
    registered = []
  }
  for (const workspace of registered) {
    if (workspace === null || typeof workspace !== 'object') continue
    if (typeof workspace.path !== 'string' || workspace.path === '') continue
    const resolved = path.resolve(workspace.path)
    if (seen.has(resolved)) continue
    seen.add(resolved)
    output.push({
      id: String(workspace.id),
      title: typeof workspace.title === 'string' && workspace.title !== '' ? workspace.title : path.basename(resolved),
      path: resolved,
    })
  }
  const working = ctx.get('workingDirectory')
  const fallback = typeof working?.defaultDirectory === 'string' ? working.defaultDirectory : ''
  if (fallback !== '' && !seen.has(path.resolve(fallback))) {
    output.push({ id: '__cwd__', title: '默认目录', path: path.resolve(fallback), synthetic: true })
  }
  return output
}

/**
 * Resolve a workspace entry by the id the panel sent.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {unknown} workspaceId
 * @returns {{ id: string, title: string, path: string }}
 */
export function findWorkspace(ctx, workspaceId) {
  const workspaces = listWorkspaces(ctx)
  const found = workspaces.find(workspace => workspace.id === workspaceId)
  if (found === undefined) throw new LauncherError('workspace-missing', '工作区不存在，请刷新后重试', 404)
  return found
}
