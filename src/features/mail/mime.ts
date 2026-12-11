// Builds the text of one email (RFC 5322 headers, MIME body) for SMTP's DATA. Pure: runs in the Durable Object and in
// tests. Bodies are UTF-8 in base64, so any text and any line length travel safely.

export type Mailbox = { address: string; name?: string }

export type Message = {
  from: Mailbox
  to: string
  subject: string
  text: string
  /** Optional HTML version; the text one is always sent too. */
  html?: string | null
}

const encoder = new TextEncoder()
const PRINTABLE = /^[\x20-\x7e]*$/

/** Base64 of the UTF-8 bytes of `value`. */
export function base64(value: string | Uint8Array): string {
  const bytes = typeof value === 'string' ? encoder.encode(value) : value
  let binary = ''
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000))
  return btoa(binary)
}

/** No header may carry a line break: that would let a value add headers of its own. */
const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').trim()

/**
 * A header value as plain text when it is printable ASCII, otherwise as RFC 2047 encoded words of at most 45 bytes
 * each (a whole character never splits across two words), folded onto continuation lines.
 */
export function encodeWords(value: string): string {
  const text = oneLine(value)
  if (PRINTABLE.test(text)) return text
  const words: string[] = []
  let chunk = ''
  for (const character of text) {
    if (encoder.encode(chunk + character).length > 45) { words.push(chunk); chunk = '' }
    chunk += character
  }
  if (chunk) words.push(chunk)
  return words.map(word => `=?UTF-8?B?${base64(word)}?=`).join('\r\n ')
}

/** `Name <address>`, the name quoted or encoded as needed. */
export function mailbox({ address, name }: Mailbox): string {
  const label = name ? oneLine(name) : ''
  if (!label) return `<${address}>`
  const shown = PRINTABLE.test(label) ? `"${label.replace(/(["\\])/g, '\\$1')}"` : encodeWords(label)
  return `${shown} <${address}>`
}

const wrap = (encoded: string) => encoded.replace(/.{1,76}/g, line => `${line}\r\n`)

const part = (type: string, body: string) =>
  `Content-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(base64(body.replace(/\r?\n/g, '\r\n')))}`

/** The whole message, lines ending in CRLF, ready for DATA (before dot-stuffing). */
export function compose(message: Message, now = new Date(), id: string = crypto.randomUUID()): string {
  const domain = message.from.address.split('@')[1] ?? 'localhost'
  const headers = [
    `From: ${mailbox(message.from)}`,
    `To: <${oneLine(message.to)}>`,
    `Subject: ${encodeWords(message.subject)}`,
    `Date: ${now.toUTCString()}`,
    `Message-ID: <${id}@${domain}>`,
    'MIME-Version: 1.0',
  ].join('\r\n')
  if (!message.html) return `${headers}\r\n${part('text/plain', message.text)}`
  const boundary = `=_${id.replace(/-/g, '')}`
  return `${headers}\r\nContent-Type: multipart/alternative; boundary="${boundary}"\r\n\r\n`
    + `--${boundary}\r\n${part('text/plain', message.text)}`
    + `--${boundary}\r\n${part('text/html', message.html)}`
    + `--${boundary}--\r\n`
}
