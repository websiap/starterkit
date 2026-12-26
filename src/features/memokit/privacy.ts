import { fail, type Failure } from './contract'
import { hideSpokenSecrets } from './spoken-secrets'

export const MASK = '[RAHASIA_DISEMBUNYIKAN]'
const privateKey = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|$)/g
const credential = /\b(?:sk-(?:ant-|proj-)?[\w-]{12,}|gh[pousr]_[\w-]{12,}|github_pat_[\w-]{12,}|(?:AKIA|ASIA)[A-Z0-9]{16}|(?:cfat_|cfut_|v1\.0-|mk_live_|mcp_(?:at|rt)_)[\w.-]{12,})\b/g
const bearer = /\bBearer[ \t]+[\w.~+/=-]+/gi
const assignment = /(\b[\w.-]*(?:secret|password|passwd|token|api[_-]?key|access[_-]?key|private[_-]?key)[\w.-]*["']?[ \t]*[:=][ \t]*)(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\r\n]+)/gi

/** The text with every recognised secret replaced. Masked text comes back unchanged. */
export function mask(text: string): string {
  const safe = text.replace(privateKey, MASK).replace(assignment, `$1${MASK}`).replace(bearer, MASK).replace(credential, MASK)
  return hideSpokenSecrets(safe, MASK)
}

/** Only validated domain fields enter here. Never include the original match in an error or log. */
export function protect<T>(value: T, mode: string): { value: T; redacted: boolean } | Failure {
  let redacted = false
  function clean(item: unknown): unknown {
    if (typeof item === 'string') {
      const safe = mask(item)
      if (safe !== item) redacted = true
      return safe
    }
    if (Array.isArray(item)) return item.map(clean)
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([key, field]) => [key, clean(field)]))
    return item
  }
  const filtered = clean(value) as T
  if (redacted && mode === 'strict') return fail('Memori ditolak karena mengandung rahasia atau kunci API.')
  return { value: filtered, redacted }
}
