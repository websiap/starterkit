import QRCode from 'qrcode'

const encoder = new TextEncoder()

function hex(bytes: Uint8Array): string {
  let result = ''
  for (const byte of bytes) result += byte.toString(16).padStart(2, '0')
  return result
}

export async function signQrCode(id: string, secret: string): Promise<string> {
  if (!secret || secret.length < 32) throw new Error('QR_SECRET must be at least 32 characters.')
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sigBytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(id)))
  const sig = hex(sigBytes).slice(0, 10)
  return `${id}.${sig}`
}

export async function verifyQrCode(code: string, secret: string): Promise<string | null> {
  if (!secret || secret.length < 32) return null
  const dotIndex = code.indexOf('.')
  if (dotIndex === -1) return null
  const id = code.slice(0, dotIndex)
  const sig = code.slice(dotIndex + 1)
  if (!id || sig.length !== 10) return null

  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const expectedBytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(id)))
  const expected = hex(expectedBytes).slice(0, 10)

  let diff = 0
  for (let i = 0; i < 10; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i)
  return diff === 0 ? id : null
}

export async function generateQrSvg(text: string): Promise<string> {
  return QRCode.toString(text, {
    type: 'svg',
    margin: 1,
    width: 320,
    color: {
      dark: '#111111',
      light: '#ffffff',
    },
  })
}
