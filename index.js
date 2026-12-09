/**
 * dsh-dev-launcher — host entry.
 *
 * Owns the plugin's HTTP routes (workspace scan, launch entries, process
 * control, console ring) and the managed child processes behind them. The
 * browser half renders the sidebar panel and talks to these routes over
 * same-origin fetch.
 *
 * It also ships the `dev-server-cycle` skill (skills/dev-server-cycle/SKILL.md)
 * and registers it as a runtime skill, so installing the plugin is enough to
 * give every session the stop → edit → restart workflow.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Config, resolveSettings } from './src/host/config.js'
import { createHandler, ROUTE_PREFIX } from './src/host/http.js'
import { ProcessManager } from './src/host/procs.js'
import { ProjectStore } from './src/host/store.js'
import { createDevLauncherTool } from './src/host/tools.js'

const SKILL_FILE = new URL('./skills/dev-server-cycle/SKILL.md', import.meta.url)

export { Config }
export const name = 'dsh-dev-launcher'
export const inject = ['webServer']

/**
 * Read the packaged skill and split its YAML frontmatter from its Markdown
 * body. `ctx.skills.register()` takes the fields separately, while `SKILL.md`
 * stays the same file the filesystem provider would read, so a copied skill
 * and the bundled one cannot drift in wording.
 * @param {URL} file - packaged SKILL.md.
 * @returns {{ name: string, description: string, content: string } | null}
 */
function readSkill(file) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return null
  }
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/.exec(text)
  if (frontmatter === null) return null
  const fields = {}
  for (const line of frontmatter[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z][A-Za-z0-9_-]*):[ \t]*(.*)$/.exec(line)
    if (pair === null) continue
    let value = pair[2].trim()
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      try { value = JSON.parse(value) } catch { /* keep the raw text */ }
    }
    fields[pair[1]] = value
  }
  const content = text.slice(frontmatter[0].length).trim()
  if (fields.name === undefined || fields.description === undefined || content === '') return null
  return { name: fields.name, description: fields.description, content }
}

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

  // The workflow skill travels with the plugin: a runtime registration makes it
  // visible in every session, in every workspace, as soon as the Host loads the
  // row — a clone only needs the plugin installed, not a manual file copy.
  const skill = readSkill(SKILL_FILE)
  if (skill !== null && typeof ctx.inject === 'function') {
    ctx.inject(['skills'], (injected) => {
      const skills = injected.get('skills')
      if (skills === undefined || skills === null || typeof skills.register !== 'function') return
      injected.effect(
        () => skills.register({
          name: skill.name,
          description: skill.description,
          content: skill.content,
          source: 'runtime',
          provider: 'dsh-dev-launcher',
          path: fileURLToPath(SKILL_FILE),
          invocation: { modelInvocable: true, userInvocable: true },
        }),
        'dsh-dev-launcher: dev-server-cycle skill',
      )
    })
  }

  // Plugin unload or profile shutdown must not leave dev servers behind.
  ctx.effect(() => () => { manager.disposeAll() }, 'dsh-dev-launcher: managed processes')
}
