// EMV QRIS payloads. Pure functions, safe on client and server.
// A payload is a sequence of [tag: 2 chars][length: 2 decimal digits][value]. QRIS payloads are ASCII,
// so string length equals byte length. Nested templates (26–51, 62, 64) stay opaque values here.

export type TlvPart = { tag: string; value: string }

export function parseTlv(payload: string): TlvPart[] {
  const parts: TlvPart[] = []
  let i = 0
  while (i < payload.length) {
    if (i + 4 > payload.length) throw new Error('Payload QRIS terpotong.')
    const tag = payload.slice(i, i + 2)
    const lengthText = payload.slice(i + 2, i + 4)
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lengthText)) throw new Error('Format payload QRIS tidak valid.')
    const value = payload.slice(i + 4, i + 4 + Number(lengthText))
    if (value.length !== Number(lengthText)) throw new Error(`Payload QRIS terpotong pada tag ${tag}.`)
    parts.push({ tag, value })
    i += 4 + value.length
  }
  return parts
}

export const serializeTlv = (parts: TlvPart[]) => parts.map(({ tag, value }) => tag + String(value.length).padStart(2, '0') + value).join('')

/** CRC16-CCITT (CCITT-FALSE): polynomial 0x1021, initial 0xFFFF, no reflection. */
export function crc16(text: string) {
  let crc = 0xffff
  for (let i = 0; i < text.length; i++) {
    crc ^= (text.charCodeAt(i) & 0xff) << 8
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc
}

const crcHex = (text: string) => crc16(text).toString(16).toUpperCase().padStart(4, '0')

export type StaticQris = { merchantName: string; city: string }

/**
 * Checks a static QRIS payload pasted by a merchant: well-formed TLV, payload format "01", a merchant
 * account template (26–51), a merchant name, and a valid CRC as the last field. Returns the outlet name
 * and city for display, or an error message in Indonesian.
 */
export function inspectStaticQris(payload: string): StaticQris | { error: string } {
  const text = payload.trim()
  if (!/^[\x20-\x7e]+$/.test(text)) return { error: 'Payload QRIS hanya boleh berisi karakter ASCII.' }
  let parts: TlvPart[]
  try { parts = parseTlv(text) } catch (error) { return { error: (error as Error).message } }
  const get = (tag: string) => parts.find(part => part.tag === tag)?.value
  if (get('00') !== '01') return { error: 'Payload QRIS harus diawali format 01.' }
  if (!parts.some(part => Number(part.tag) >= 26 && Number(part.tag) <= 51)) return { error: 'Payload QRIS tidak memuat akun merchant.' }
  const last = parts.at(-1)
  if (last?.tag !== '63' || text.slice(-4).toUpperCase() !== crcHex(text.slice(0, -4))) return { error: 'CRC payload QRIS tidak cocok. Salin ulang payload lengkap.' }
  const merchantName = get('59')
  if (!merchantName) return { error: 'Payload QRIS tidak memuat nama merchant.' }
  return { merchantName, city: get('60') ?? '' }
}

/**
 * Turns an outlet's static QRIS payload into a dynamic one for an exact amount: tag 01 becomes "12"
 * (dynamic), tag 54 holds the amount (inserted in tag order when missing), and the CRC (tag 63) is
 * recomputed over the whole payload including the "6304" marker, as EMVCo specifies.
 */
export function buildDynamicQris(staticPayload: string, amount: number) {
  const parts = parseTlv(staticPayload.trim()).filter(part => part.tag !== '63')
  const initiation = parts.find(part => part.tag === '01')
  if (initiation) initiation.value = '12'
  const value = String(Math.round(amount))
  const existing = parts.find(part => part.tag === '54')
  if (existing) existing.value = value
  else {
    const next = parts.findIndex(part => Number(part.tag) > 54)
    parts.splice(next === -1 ? parts.length : next, 0, { tag: '54', value })
  }
  const body = serializeTlv(parts) + '6304'
  return body + crcHex(body)
}
