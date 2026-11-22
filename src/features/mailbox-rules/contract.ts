// Shapes and validation shared by the rules' server, routes, email handler, and admin page. Pure.

export const FIELDS = ['to', 'from', 'subject'] as const
export const MATCHES = ['contains', 'equals', 'starts', 'ends'] as const
export const ACTIONS = ['store', 'forward', 'reject', 'drop'] as const
export type RuleField = typeof FIELDS[number]
export type RuleMatch = typeof MATCHES[number]
export type RuleAction = typeof ACTIONS[number]

export const MAX_RULES = 200
export const MAX_VALUE = 200
const EMAIL = /^[^\s@<>()",;:]{1,64}@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/

export type RuleInput = {
  name: string
  field: RuleField
  match: RuleMatch
  value: string
  action: RuleAction
  /** Only for `forward`: an address verified in Email Routing. Empty otherwise. */
  forwardTo: string
  /** Only for `forward`: store a copy in the inbox too. */
  keepCopy: boolean
  enabled: boolean
}

export type RuleInfo = RuleInput & { id: string; position: number; hits: number; last_hit_at: number | null }
export type RuleList = { domain: string; items: RuleInfo[] }

/** What a rule sees of a message, before its body is read. Lowercased; `from` holds the envelope sender, the From address, and its name. */
export type Envelope = { to: string; from: string[]; subject: string }
/** What the email handler needs of the first rule that matched. */
export type Verdict = { ruleId: string; action: RuleAction; forwardTo: string; keepCopy: boolean }

export const RULE_HINT = 'Kondisi, nilai (1-200 karakter), dan tindakan wajib diisi. Teruskan butuh alamat email tujuan.'

const pick = <T extends string>(list: readonly T[], value: unknown): T | null => (list as readonly unknown[]).includes(value) ? value as T : null

/** A whole rule from a request body, or null when anything is missing or malformed. */
export function parseRule(body: Record<string, unknown> | null): RuleInput | null {
  if (!body) return null
  const field = pick(FIELDS, body.field)
  const match = pick(MATCHES, body.match)
  const action = pick(ACTIONS, body.action)
  const name = body.name === undefined ? '' : body.name
  if (!field || !match || !action || typeof name !== 'string' || name.trim().length > 60) return null
  if (typeof body.value !== 'string' || !body.value.trim() || body.value.trim().length > MAX_VALUE) return null
  let forwardTo = ''
  if (action === 'forward') {
    if (typeof body.forwardTo !== 'string' || !EMAIL.test(body.forwardTo.trim().toLowerCase())) return null
    forwardTo = body.forwardTo.trim().toLowerCase()
  }
  if (body.keepCopy !== undefined && typeof body.keepCopy !== 'boolean') return null
  if (body.enabled !== undefined && typeof body.enabled !== 'boolean') return null
  return {
    name: name.trim(), field, match, value: body.value.trim().toLowerCase(), action, forwardTo,
    keepCopy: action === 'forward' ? body.keepCopy !== false : false,
    enabled: body.enabled !== false,
  }
}

/** Whether one rule's condition holds for the message. */
export function matches(rule: Pick<RuleInput, 'field' | 'match' | 'value'>, envelope: Envelope): boolean {
  const candidates = rule.field === 'from' ? envelope.from : [rule.field === 'to' ? envelope.to : envelope.subject]
  return candidates.some(text => {
    switch (rule.match) {
      case 'contains': return text.includes(rule.value)
      case 'equals': return text === rule.value
      case 'starts': return text.startsWith(rule.value)
      case 'ends': return text.endsWith(rule.value)
    }
  })
}

export const isId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value)
