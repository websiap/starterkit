import { describe, expect, it } from 'vitest'
import { base64, compose, encodeWords, mailbox } from './mime'

const decode = (encoded: string) => new TextDecoder().decode(Uint8Array.from(atob(encoded.replace(/\r\n/g, '')), c => c.charCodeAt(0)))

describe('headers', () => {
  it('keeps printable ASCII as it is and encodes the rest in words of at most 45 bytes', () => {
    expect(encodeWords('Undangan bergabung')).toBe('Undangan bergabung')
    const long = 'Undangan ke Ruang Tim — selamat bergabung, semoga betah bekerja bersama kami 🎉'
    const encoded = encodeWords(long)
    const words = encoded.split('\r\n ')
    expect(words.length).toBeGreaterThan(1)
    for (const word of words) expect(word).toMatch(/^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/)
    expect(words.map(word => decode(word.slice(10, -2))).join('')).toBe(long)
  })

  it('removes line breaks so a value cannot add headers', () => {
    expect(encodeWords('Halo\r\nBcc: someone@evil.test')).toBe('Halo Bcc: someone@evil.test')
    expect(mailbox({ address: 'a@b.id', name: 'X\nBcc: y' })).toBe('"X Bcc: y" <a@b.id>')
  })

  it('quotes or encodes the display name', () => {
    expect(mailbox({ address: 'a@b.id' })).toBe('<a@b.id>')
    expect(mailbox({ address: 'a@b.id', name: 'Tim "A"' })).toBe('"Tim \\"A\\"" <a@b.id>')
    expect(mailbox({ address: 'a@b.id', name: 'Café' })).toBe(`=?UTF-8?B?${base64('Café')}?= <a@b.id>`)
  })
})

describe('compose', () => {
  const now = new Date('2026-12-12T03:04:05Z')

  it('writes a text-only message in base64', () => {
    const message = compose({ from: { address: 'noreply@kantor.id', name: 'Kantor' }, to: 'b@c.id', subject: 'Halo', text: 'Baris satu\nBaris dua' }, now, 'abc')
    const [headers, body] = message.split('\r\n\r\n')
    expect(headers).toBe([
      'From: "Kantor" <noreply@kantor.id>', 'To: <b@c.id>', 'Subject: Halo', 'Date: Sat, 12 Dec 2026 03:04:05 GMT',
      'Message-ID: <abc@kantor.id>', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64',
    ].join('\r\n'))
    expect(decode(body!)).toBe('Baris satu\r\nBaris dua')
    for (const line of message.split('\r\n')) expect(line.length).toBeLessThanOrEqual(998)
  })

  it('sends text and HTML as multipart/alternative', () => {
    const message = compose({ from: { address: 'n@k.id' }, to: 'b@c.id', subject: 'S', text: 'teks', html: '<p>html</p>' }, now, '1-2')
    expect(message).toContain('Content-Type: multipart/alternative; boundary="=_12"')
    expect(message).toContain('--=_12\r\nContent-Type: text/plain; charset=UTF-8')
    expect(message).toContain('--=_12\r\nContent-Type: text/html; charset=UTF-8')
    expect(message.endsWith('--=_12--\r\n')).toBe(true)
    expect(message).toContain(base64('<p>html</p>'))
  })
})
