/** dsh-dev-launcher host: shared errors and small payload helpers. */
import path from 'node:path'

/** An expected failure the panel can show as text instead of a broken request. */
export class LauncherError extends Error {
  /**
   * @param {string} code - stable machine code the client may translate.
   * @param {string} message - human-readable reason.
   * @param {number} status - HTTP status for the JSON envelope.
   * @param {Record<string, unknown>} [details] - structured extras the panel may act on (e.g. port owners).
   */
  constructor(code, message, status = 400, details = undefined) {
    super(message)
    this.name = 'LauncherError'
    this.code = code
    this.status = status
    this.details = details
  }
}

/**
 * @param {string} message - reason shown to the user.
 * @returns {LauncherError}
 */
export function badRequest(message) {
  return new LauncherError('bad-request', message, 400)
}

/**
 * @param {unknown} error - anything thrown.
 * @returns {string}
 */
export function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Require a non-empty absolute directory path.
 * @param {unknown} value - payload field.
 * @param {string} label - field name for the message.
 * @returns {string} the resolved absolute path.
 */
export function requireDirectory(value, label) {
  if (typeof value !== 'string' || value.trim() === '') throw badRequest(label + ' 不能为空')
  if (!path.isAbsolute(value)) throw badRequest(label + ' 必须是绝对路径')
  return path.resolve(value)
}

/**
 * Require an id-shaped string (our own generated project ids).
 * @param {unknown} value - payload field.
 * @param {string} label - field name for the message.
 * @returns {string}
 */
export function requireId(value, label) {
  if (typeof value !== 'string' || value.trim() === '') throw badRequest(label + ' 不能为空')
  return value.trim()
}

/**
 * Parse an optional TCP port: undefined/null/'' means "no port".
 * @param {unknown} value - payload field.
 * @returns {number | null}
 */
export function optionalPort(value) {
  if (value === undefined || value === null || value === '') return null
  const port = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw badRequest('端口范围为 1–65535，留空表示不注入端口')
  return port
}

/**
 * Whether `child` stays inside `parent` (both absolute, already resolved).
 * @param {string} parent - workspace root.
 * @param {string} child - project directory.
 * @returns {boolean}
 */
export function isInside(parent, child) {
  const relative = path.relative(parent, child)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}
