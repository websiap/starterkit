import { addressParser, decodeWords } from 'postal-mime'
import { database } from '@/server/db'
import type { Envelope } from './contract'

// The rules' step in the mailbox's email handler, in the Worker. It runs before the message's body is read: rules see
// only the envelope and the headers, and `message.forward` must come before anything consumes `message.raw`.

/** The reason a rejecting rule gives the sending server, in English like any SMTP reply. */
export const REJECTED = 'Message rejected'

/** `store`: go on as usual. `stop`: handled (rejected, dropped, or forwarded without a copy). `copy`: forwarded, store a copy. */
export type RuleOutcome = 'store' | 'stop' | 'copy'

export function envelopeOf(message: ForwardableEmailMessage): Envelope {
  let header: { name?: string; address?: string } | undefined
  try {
    const [first] = addressParser(message.headers.get('from') ?? '')
    header = first && 'group' in first && first.group ? first.group[0] : first
  } catch { /* a From header the parser cannot read: the envelope sender still counts */ }
  let subject = message.headers.get('subject') ?? ''
  try { subject = decodeWords(subject) } catch { /* keep it encoded */ }
  return {
    to: message.to.trim().toLowerCase(),
    from: [...new Set([message.from, header?.address ?? '', header?.name ?? ''].map(text => text.trim().toLowerCase()).filter(Boolean))],
    subject: subject.replace(/\s+/g, ' ').trim().toLowerCase(),
  }
}

export async function applyRules(message: ForwardableEmailMessage, env: Cloudflare.Env): Promise<RuleOutcome> {
  const verdict = await database(env).mailboxRulesVerdict(envelopeOf(message))
  switch (verdict?.action) {
    case undefined:
    case 'store':
      return 'store'
    case 'reject':
      message.setReject(REJECTED)
      return 'stop'
    case 'drop':
      return 'stop'
    case 'forward':
      try {
        await message.forward(verdict.forwardTo)
      } catch (error) {
        // An unverified destination, most likely. The message is kept rather than lost.
        console.warn('mailbox-rules: forward failed, storing instead', verdict.ruleId, error instanceof Error ? error.message : 'unexpected error')
        return 'store'
      }
      return verdict.keepCopy ? 'copy' : 'stop'
  }
}
