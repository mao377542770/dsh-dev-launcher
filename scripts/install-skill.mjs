#!/usr/bin/env node
/**
 * Install the bundled `dev-server-cycle` skill into a DSH skill root.
 *
 * The plugin already registers this skill at runtime (index.js +
 * ctx.skills.register), so an installed plugin needs no copy. This script is for
 * a machine that only cloned the repository, or for someone who wants the
 * editable filesystem copy that DSH's filesystem provider hot-reloads.
 *
 * Usage:
 *   node scripts/install-skill.mjs                 # -> $DSH_HOME/skills (or ~/.dsh/skills)
 *   node scripts/install-skill.mjs --dir <skills>  # -> <skills>/dev-server-cycle
 *   node scripts/install-skill.mjs --project <dir> # -> <dir>/.dsh/skills/dev-server-cycle
 */
import { cp, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const NAME = 'dev-server-cycle'
const SOURCE_DIR = fileURLToPath(new URL('../skills/' + NAME, import.meta.url))

/** Parse the few flags this script accepts. */
function parseArgs(argv) {
  const options = { root: '', help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') {
      options.help = true
    } else if (arg === '--dir') {
      options.root = argv[index + 1] ?? ''
      index += 1
    } else if (arg === '--project') {
      const project = argv[index + 1] ?? ''
      index += 1
      if (project !== '') options.root = path.join(project, '.dsh', 'skills')
    }
  }
  return options
}

const options = parseArgs(process.argv.slice(2))
if (options.help) {
  console.log('用法：node scripts/install-skill.mjs [--dir <skills 目录> | --project <项目根目录>]')
  process.exit(0)
}

const home = process.env.DSH_HOME !== undefined && process.env.DSH_HOME.trim() !== ''
  ? process.env.DSH_HOME.trim()
  : path.join(os.homedir(), '.dsh')
const skillsRoot = options.root !== '' ? path.resolve(options.root) : path.join(home, 'skills')
const destination = path.join(skillsRoot, NAME)

await mkdir(skillsRoot, { recursive: true })
await cp(SOURCE_DIR, destination, { recursive: true, force: true })

console.log('已安装 skill ' + NAME)
console.log('  来源：' + SOURCE_DIR)
console.log('  目标：' + destination)
console.log('DSH 会热加载新 skill，正在运行的会话下一步就能在 skill 目录里看到它。')
