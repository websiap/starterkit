// Pure-TypeScript Conditional Logic JSON AST engine and snippet interpolator.
// Zero `eval()` / `new Function()`. Shared by browser live preview and Durable Object server validation.

import type { RunDetail, RunValues, WorkflowSchemaV1 } from './contract'

export const LOGIC_OPS = [
  'is',
  'is_not',
  'contains',
  'not_contains',
  'is_empty',
  'is_not_empty',
  'gt',
  'lt',
  'in',
] as const
export type LogicOp = (typeof LOGIC_OPS)[number]

export type LogicCondition = {
  fieldKey: string
  op: LogicOp
  value?: string | number | string[] | null
}

export type LogicAction = {
  effect: 'show' | 'hide'
  targetType: 'field' | 'task'
  targetKey: string
}

export type LogicRuleV1 = {
  id: string
  note?: string
  match: 'all' | 'any'
  conditions: LogicCondition[]
  actions: LogicAction[]
}

export type LogicEvaluation = {
  hiddenTasks: Set<string>
  hiddenFields: Set<string>
}

function isEmptyVal(val: unknown): boolean {
  if (val === null || val === undefined) return true
  if (typeof val === 'string') return val.trim().length === 0
  if (Array.isArray(val)) return val.length === 0
  return false
}

function toComparableString(val: unknown): string {
  if (val === null || val === undefined) return ''
  if (typeof val === 'string') return val.trim()
  if (typeof val === 'number') return String(val)
  if (Array.isArray(val)) {
    return val
      .map((item) => (typeof item === 'string' || typeof item === 'number' ? String(item) : ''))
      .filter(Boolean)
      .join(', ')
  }
  return ''
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val.trim())
    return Number.isFinite(n) ? n : null
  }
  return null
}

export function evaluateCondition(cond: LogicCondition, values: RunValues): boolean {
  const raw = values[cond.fieldKey]
  switch (cond.op) {
    case 'is_empty':
      return isEmptyVal(raw)
    case 'is_not_empty':
      return !isEmptyVal(raw)
    case 'is': {
      const target = toComparableString(cond.value)
      if (Array.isArray(raw)) {
        return raw.some((item) => String(item).toLowerCase() === target.toLowerCase())
      }
      return toComparableString(raw).toLowerCase() === target.toLowerCase()
    }
    case 'is_not': {
      const target = toComparableString(cond.value)
      if (Array.isArray(raw)) {
        return !raw.some((item) => String(item).toLowerCase() === target.toLowerCase())
      }
      return toComparableString(raw).toLowerCase() !== target.toLowerCase()
    }
    case 'contains': {
      const needle = toComparableString(cond.value).toLowerCase()
      if (!needle) return false
      return toComparableString(raw).toLowerCase().includes(needle)
    }
    case 'not_contains': {
      const needle = toComparableString(cond.value).toLowerCase()
      if (!needle) return true
      return !toComparableString(raw).toLowerCase().includes(needle)
    }
    case 'gt': {
      const a = toFiniteNumber(raw)
      const b = toFiniteNumber(cond.value)
      return a !== null && b !== null && a > b
    }
    case 'lt': {
      const a = toFiniteNumber(raw)
      const b = toFiniteNumber(cond.value)
      return a !== null && b !== null && a < b
    }
    case 'in': {
      const list = Array.isArray(cond.value)
        ? cond.value.map((v) => String(v).trim().toLowerCase()).filter(Boolean)
        : toComparableString(cond.value)
            .split(',')
            .map((v) => v.trim().toLowerCase())
            .filter(Boolean)
      if (!list.length) return false
      if (Array.isArray(raw)) {
        return raw.some((item) => list.includes(String(item).trim().toLowerCase()))
      }
      return list.includes(toComparableString(raw).toLowerCase())
    }
  }
}

export function evaluateRule(rule: LogicRuleV1, values: RunValues): boolean {
  if (!rule.conditions.length) return false
  if (rule.match === 'any') {
    return rule.conditions.some((c) => evaluateCondition(c, values))
  }
  return rule.conditions.every((c) => evaluateCondition(c, values))
}

/**
 * Evaluates all Conditional Logic AST rules against current `values`.
 * - Targets referenced by at least one `show` action start hidden by default until a matching `show` rule reveals them.
 * - Targets only referenced by `hide` actions start visible by default and hide when a matching `hide` rule triggers.
 * - If both `show` and `hide` match simultaneously on the same target, `hide` takes precedence.
 */
export function evaluateLogic(schema: WorkflowSchemaV1, values: RunValues): LogicEvaluation {
  const showControlledTasks = new Set<string>()
  const showControlledFields = new Set<string>()
  const shownTasks = new Set<string>()
  const shownFields = new Set<string>()
  const forceHiddenTasks = new Set<string>()
  const forceHiddenFields = new Set<string>()

  for (const rule of schema.rules ?? []) {
    for (const action of rule.actions) {
      if (action.effect === 'show') {
        if (action.targetType === 'task') showControlledTasks.add(action.targetKey)
        else showControlledFields.add(action.targetKey)
      }
    }
    if (!evaluateRule(rule, values)) continue
    for (const action of rule.actions) {
      if (action.effect === 'hide') {
        if (action.targetType === 'task') forceHiddenTasks.add(action.targetKey)
        else forceHiddenFields.add(action.targetKey)
      } else {
        if (action.targetType === 'task') shownTasks.add(action.targetKey)
        else shownFields.add(action.targetKey)
      }
    }
  }

  const hiddenTasks = new Set<string>(forceHiddenTasks)
  for (const key of showControlledTasks) {
    if (!shownTasks.has(key)) hiddenTasks.add(key)
  }

  const hiddenFields = new Set<string>(forceHiddenFields)
  for (const key of showControlledFields) {
    if (!shownFields.has(key)) hiddenFields.add(key)
  }

  return { hiddenTasks, hiddenFields }
}

/**
 * `evaluateLogic` for a run as its caller got it. Rules that depend on a task the caller may not see are not in the
 * schema; their targets, which no rule in it mentions, stay as the Durable Object last computed them.
 */
export function evaluateRunLogic(run: Pick<RunDetail, 'schema' | 'taskRuns' | 'hiddenFields'>, values: RunValues): LogicEvaluation {
  const live = evaluateLogic(run.schema, values)
  const ruled = new Set(run.schema.rules.flatMap((r) => r.actions.map((a) => `${a.targetType}:${a.targetKey}`)))
  for (const task of run.taskRuns) {
    if (task.isHidden && !ruled.has(`task:${task.taskKey}`)) live.hiddenTasks.add(task.taskKey)
  }
  for (const key of run.hiddenFields) if (!ruled.has(`field:${key}`)) live.hiddenFields.add(key)
  return live
}

/** Safely interpolates `{{field_key}}` placeholders in a snippet template into plain text (never HTML). */
export function interpolateSnippet(template: string, values: RunValues): string {
  return template.replace(/\{\{\s*([a-z][a-z0-9_]{0,47})\s*\}\}/g, (_match, key: string) => {
    const val = values[key]
    if (val === null || val === undefined || val === '') return `[${key}]`
    if (typeof val === 'string' || typeof val === 'number') return String(val)
    if (Array.isArray(val)) {
      if (val.length === 0) return `[${key}]`
      if (typeof val[0] === 'string') return (val as string[]).join(', ')
      return `${val.length} baris`
    }
    if (typeof val === 'object' && 'filename' in val && typeof val.filename === 'string') {
      return val.filename
    }
    return `[${key}]`
  })
}
