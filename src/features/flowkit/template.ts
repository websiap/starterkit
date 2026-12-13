// Pure, eval-free template variable resolver for Flowkit step parameters.
// Supports {{trigger.body.email}}, {{step1.formatted}}, {{step_42.items[0].name}}, {{steps.0.body.id}}.

const SINGLE_EXPR = /^\{\{\s*([^{}]+?)\s*\}\}$/
const INLINE_EXPR = /\{\{\s*([^{}]+?)\s*\}\}/g
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export type TemplateScope = Record<string, unknown>

/** Parse a dot/bracket path like `trigger.body.items[0].name` or `trigger.headers["x-sig"]` into segments. */
export function parsePath(expr: string): string[] {
  const segments: string[] = []
  let i = 0
  const n = expr.length
  while (i < n) {
    if (expr[i] === '.') {
      i++
      continue
    }
    if (expr[i] === '[') {
      i++
      if (i >= n) break
      const quote = expr[i]
      if (quote === '"' || quote === "'") {
        i++
        let token = ''
        while (i < n && expr[i] !== quote) {
          if (expr[i] === '\\' && i + 1 < n) {
            i++
            token += expr[i]
          } else {
            token += expr[i]
          }
          i++
        }
        if (expr[i] === quote) i++
        if (expr[i] === ']') i++
        segments.push(token)
      } else {
        let token = ''
        while (i < n && expr[i] !== ']') {
          token += expr[i]
          i++
        }
        if (expr[i] === ']') i++
        const trimmed = token.trim()
        if (trimmed) segments.push(trimmed)
      }
      continue
    }
    let token = ''
    while (i < n && expr[i] !== '.' && expr[i] !== '[') {
      token += expr[i]
      i++
    }
    const trimmed = token.trim()
    if (trimmed) segments.push(trimmed)
  }
  return segments
}

/** Resolve a single expression path against `scope` without eval or prototype access. */
export function lookupPath(scope: TemplateScope, expr: string): unknown {
  const segments = parsePath(expr)
  if (segments.length === 0) return undefined
  let current: unknown = scope
  for (const key of segments) {
    if (FORBIDDEN_KEYS.has(key)) return undefined
    if (current === null || current === undefined) return undefined
    if (Array.isArray(current)) {
      const idx = Number(key)
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) return undefined
      current = current[idx]
    } else if (typeof current === 'object') {
      if (!Object.prototype.hasOwnProperty.call(current, key)) return undefined
      current = (current as Record<string, unknown>)[key]
    } else {
      return undefined
    }
  }
  return current
}

function stringifyInterpolated(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return ''
  }
}

/**
 * Resolve any parameter value (string, array, plain object, or primitive) against `scope`.
 * - A standalone `"{{expr}}"` returns the raw typed value (number, boolean, object, array, string, or undefined).
 * - Embedded `"Hello {{trigger.body.name}}!"` interpolates each expression as a string (missing → empty string).
 */
export function resolveValue(value: unknown, scope: TemplateScope): unknown {
  if (typeof value === 'string') {
    const exact = SINGLE_EXPR.exec(value)
    if (exact) return lookupPath(scope, exact[1]!)
    if (!value.includes('{{')) return value
    return value.replace(INLINE_EXPR, (_match, expr: string) => stringifyInterpolated(lookupPath(scope, expr)))
  }
  if (Array.isArray(value)) {
    return value.map(item => resolveValue(item, scope))
  }
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(k)) continue
      out[k] = resolveValue(v, scope)
    }
    return out
  }
  return value
}

/** Build the variable scope from prior step outputs (`trigger`, `step<pos>`, `step_<id>`, and `steps`). */
export function buildScope(entries: readonly { stepId: number; position: number; output: unknown }[]): TemplateScope {
  const scope: TemplateScope = {}
  const byPos: Record<string, unknown> = {}
  for (const entry of entries) {
    byPos[String(entry.position)] = entry.output
    scope[`step${entry.position}`] = entry.output
    scope[`step_${entry.stepId}`] = entry.output
    if (entry.position === 0) scope.trigger = entry.output
  }
  scope.steps = byPos
  return scope
}
