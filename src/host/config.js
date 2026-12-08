/**
 * dsh-dev-launcher host: row Config.
 *
 * `@deepseek-ai/schemastery` resolves LAZILY. A static peer import would make
 * the Loader skip the whole row when the package is not resolvable, so a
 * missing schema degrades to the defaults below instead of an inactive plugin.
 */
let Schema = null
try {
  Schema = (await import('@deepseek-ai/schemastery')).default
} catch (error) {
  console.warn('[dsh-dev-launcher] @deepseek-ai/schemastery is not resolvable; plugin settings keep their defaults: '
    + (error && error.message ? error.message : String(error)))
}

/** Values used when the row config omits a field (or Config is unavailable). */
export const DEFAULTS = {
  /** How many directory levels below a workspace root are scanned for package.json. */
  scanDepth: 3,
  /** Lines kept per project for the in-panel console. */
  maxLogLines: 600,
  /** Maximum number of package.json candidates reported by one scan. */
  maxCandidates: 200,
}

export const Config = Schema === null ? undefined : Schema.object({
  scanDepth: Schema.number().default(DEFAULTS.scanDepth),
  maxLogLines: Schema.number().default(DEFAULTS.maxLogLines),
  maxCandidates: Schema.number().default(DEFAULTS.maxCandidates),
})

/**
 * Merge a row config over the defaults, rejecting values outside the supported range.
 * @param {Record<string, unknown> | undefined} config - the loader row config.
 * @returns {{ scanDepth: number, maxLogLines: number, maxCandidates: number }}
 */
export function resolveSettings(config) {
  const pick = (value, fallback, min, max) => {
    const parsed = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10)
    if (!Number.isFinite(parsed)) return fallback
    return Math.min(max, Math.max(min, Math.trunc(parsed)))
  }
  return {
    scanDepth: pick(config?.scanDepth, DEFAULTS.scanDepth, 0, 8),
    maxLogLines: pick(config?.maxLogLines, DEFAULTS.maxLogLines, 50, 5000),
    maxCandidates: pick(config?.maxCandidates, DEFAULTS.maxCandidates, 10, 2000),
  }
}
