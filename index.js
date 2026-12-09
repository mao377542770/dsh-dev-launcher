/**
 * dsh-dev-launcher — host entry.
 *
 * Owns the plugin's HTTP routes (workspace scan, launch entries, process
 * control, console ring) and the managed child processes behind them. The
 * browser half renders the sidebar panel and talks to these routes over
 * same-origin fetch.
 */
import { Config, resolveSettings } from './src/host/config.js'
import { createHandler, ROUTE_PREFIX } from './src/host/http.js'
import { ProcessManager } from './src/host/procs.js'
import { ProjectStore } from './src/host/store.js'
import { createDevLauncherTool } from './src/host/tools.js'

export { Config }
export const name = 'dsh-dev-launcher'
export const inject = ['webServer']

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx - host plugin context.
 * @param {Record<string, unknown> | undefined} config - row config.
 */
export function apply(ctx, config) {
  const settings = resolveSettings(config)
  const store = new ProjectStore()
  const manager = new ProcessManager({ maxLogLines: settings.maxLogLines })
  const deps = { ctx, store, manager, settings }

  ctx.effect(
    () => ctx.webServer.register({ kind: 'prefix', path: ROUTE_PREFIX, handler: createHandler(deps) }),
    'dsh-dev-launcher: api routes',
  )

  // The model-facing half: same store and process manager as the panel, so the
  // agent reads exactly the console the user sees. The tools service is
  // optional — a profile without it keeps the panel only.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['tools'], (injected) => {
      const tools = injected.get('tools')
      if (tools === undefined || tools === null || typeof tools.register !== 'function') return
      injected.effect(
        () => tools.register(createDevLauncherTool({ ctx, store, manager })),
        'dsh-dev-launcher: dev_launcher tool',
      )
    })
  }

  // Plugin unload or profile shutdown must not leave dev servers behind.
  ctx.effect(() => () => { manager.disposeAll() }, 'dsh-dev-launcher: managed processes')
}
