// Values another page may hand to a document form through its query string, and where to go after saving:
// `?date=&account=&amount=&return=`. The form knows nothing of the page that sent them (banking creates a payment from a
// statement line this way). `amount` is in the currency's minor unit; `return` must be a path inside the app.
import { isDate } from '../contract'

export type FormPrefill = { date?: string; accountId?: number; amount?: number; returnTo?: string }

const positive = (text: string | null) => (text && /^\d{1,15}$/.test(text) && Number(text) > 0 ? Number(text) : undefined)

export function readPrefill(params: URLSearchParams): FormPrefill {
  const date = params.get('date')
  const back = params.get('return')
  return {
    ...(isDate(date) ? { date } : {}),
    ...(positive(params.get('account')) ? { accountId: positive(params.get('account')) } : {}),
    ...(positive(params.get('amount')) ? { amount: positive(params.get('amount')) } : {}),
    // Only a path of this app: never another site (`//host`, `https:`) through an open redirect.
    ...(back && back.startsWith('/app/') && !back.includes('\\') ? { returnTo: back } : {}),
  }
}

/** `returnTo` with `source=<type>:<id>` added, so the page that sent the user can link what was saved. */
export function returnWithSource(returnTo: string, type: string, id: number): string {
  return `${returnTo}${returnTo.includes('?') ? '&' : '?'}source=${encodeURIComponent(`${type}:${id}`)}`
}
