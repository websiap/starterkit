// Phone numbers, the login (docs/armada/SPEC.md 2). Pure: src/project/config.ts and the browser import it.
// The approach of usecase/donations (whatsapp.ts).

/**
 * A phone number typed any common way (`0812-3456-7890`, `+62 812 3456 7890`, `812 3456 7890`, `0062…`) as the stored
 * digits: country code first, no `+`, spaces, or leading `0`. A number without `+` or `00` is Indonesian. Null when the
 * value is not a number, or not 8–15 digits.
 */
export function phoneNumber(typed: string): string | null {
  const value = typed.trim()
  if (!/^\+?[\d\s().-]+$/.test(value)) return null
  let digits = value.replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  else if (!value.startsWith('+')) {
    if (digits.startsWith('0')) digits = `62${digits.slice(1)}`
    else if (digits.startsWith('8')) digits = `62${digits}`
  }
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null
}

/** ProjectConfig `username.normalize`: a number becomes its stored digits; a plain name (the first admin's) stays. */
export const loginName = (typed: string): string => phoneNumber(typed) ?? typed

/** A stored login as people write it: `0812-3456-7890`, `+60123456789`. A plain name stays. */
export function phoneText(login: string): string {
  if (!/^[1-9]\d{7,14}$/.test(login)) return login
  if (!login.startsWith('62')) return `+${login}`
  const local = `0${login.slice(2)}`
  return local.startsWith('08') ? local.replace(/^(\d{4})(\d{4})(\d+)$/, '$1-$2-$3') : local
}

/** What to look for in the stored logins when `typed` is a number or a part of one (`0812-34`, `+62 812`); other text stays. */
export function numberSearch(typed: string): string {
  if (!/^\+?[\d\s().-]*\d[\d\s().-]*$/.test(typed)) return typed
  const digits = typed.replace(/\D/g, '')
  if (digits.startsWith('00')) return digits.slice(2)
  return digits.startsWith('0') ? `62${digits.slice(1)}` : digits
}
