// Shapes and validation shared by the rules' server, routes, email handler, and admin page. Pure.

export const FIELDS = ['any', 'to', 'from', 'subject'] as const
export const MATCHES = ['contains', 'equals', 'starts', 'ends'] as const
export const ACTIONS = ['store', 'forward', 'reject', 'drop'] as const
/** `full`: the whole text in parts. `short`: a snippet and the link. `notify`: one line and the link. */
export const TELEGRAM_FORMATS = ['full', 'short', 'notify'] as const
export type RuleField = typeof FIELDS[number]
export type RuleMatch = typeof MATCHES[number]
export type RuleAction = typeof ACTIONS[number]
export type TelegramFormat = typeof TELEGRAM_FORMATS[number]
export type TelegramStyle = { format: TelegramFormat; rich: boolean }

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
  /** Also send to the Telegram chat. Only when the message is stored: `store`, or `forward` with a copy. */
  telegram: boolean
  telegramFormat: TelegramFormat
  /** Bold labels (Telegram's HTML); the mail's own text is escaped. */
  telegramRich: boolean
  enabled: boolean
}

export type RuleInfo = RuleInput & { id: string; position: number; hits: number; last_hit_at: number | null }
export type RuleList = { domain: string; items: RuleInfo[] }

/** What a rule sees of a message, before its body is read. Lowercased; `from` holds the envelope sender, the From address, and its name. */
export type Envelope = { to: string; from: string[]; subject: string }
/** What the email handler needs of the first rule that matched. */
export type Verdict = { ruleId: string; action: RuleAction; forwardTo: string; keepCopy: boolean; telegram: TelegramStyle | null }

export const RULE_HINT = 'Kondisi, nilai (1-200 karakter, kecuali Semua email), dan tindakan wajib diisi. Teruskan butuh alamat email tujuan. Telegram hanya untuk email yang disimpan.'

const pick = <T extends string>(list: readonly T[], value: unknown): T | null => (list as readonly unknown[]).includes(value) ? value as T : null

/** A whole rule from a request body, or null when anything is missing or malformed. */
export function parseRule(body: Record<string, unknown> | null): RuleInput | null {
  if (!body) return null
  const field = pick(FIELDS, body.field)
  const match = pick(MATCHES, body.match)
  const action = pick(ACTIONS, body.action)
  const name = body.name === undefined ? '' : body.name
  if (!field || !match || !action || typeof name !== 'string' || name.trim().length > 60) return null
  const value = field === 'any' ? '' : typeof body.value === 'string' ? body.value.trim().toLowerCase() : null
  if (value === null || (field !== 'any' && (!value || value.length > MAX_VALUE))) return null
  let forwardTo = ''
  if (action === 'forward') {
    if (typeof body.forwardTo !== 'string' || !EMAIL.test(body.forwardTo.trim().toLowerCase())) return null
    forwardTo = body.forwardTo.trim().toLowerCase()
  }
  for (const flag of ['keepCopy', 'telegram', 'telegramRich', 'enabled']) if (body[flag] !== undefined && typeof body[flag] !== 'boolean') return null
  const keepCopy = action === 'forward' ? body.keepCopy !== false : false
  const telegram = body.telegram === true
  if (telegram && !(action === 'store' || keepCopy)) return null
  const telegramFormat = body.telegramFormat === undefined ? 'full' : pick(TELEGRAM_FORMATS, body.telegramFormat)
  if (!telegramFormat) return null
  return {
    name: name.trim(), field, match, value, action, forwardTo, keepCopy,
    telegram, telegramFormat, telegramRich: telegram && body.telegramRich === true,
    enabled: body.enabled !== false,
  }
}

/** Whether one rule's condition holds for the message. */
export function matches(rule: Pick<RuleInput, 'field' | 'match' | 'value'>, envelope: Envelope): boolean {
  if (rule.field === 'any') return true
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
