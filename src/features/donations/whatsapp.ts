// WhatsApp numbers, the login identifier (docs/donations/DESIGN.md §2). Pure: src/project/config.ts and the browser
// import it.

/**
 * A WhatsApp number typed any common way (`0812-3456-7890`, `+62 812 3456 7890`, `812 3456 7890`, `0062…`) as the
 * stored digits: country code first, no `+`, spaces or leading `0`. A number without `+` or `00` is Indonesian.
 * Null when the value is not a number, or not 8–15 digits.
 */
export function whatsappNumber(typed: string): string | null {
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

/**
 * ProjectConfig `username.normalize`: a typed number becomes its stored digits; anything else stays as typed, so a
 * legacy account kept under its sanitized username still signs in.
 */
export const loginName = (typed: string): string => whatsappNumber(typed) ?? typed
