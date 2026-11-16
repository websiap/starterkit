import { describe, expect, it } from 'vitest'
import { buildDynamicQris, crc16, inspectStaticQris, parseTlv } from '@/features/gb/qris/emv'
import { STATIC_QRIS, tlv } from './testing'

const crcHex = (text: string) => crc16(text).toString(16).toUpperCase().padStart(4, '0')
const tags = (payload: string) => Object.fromEntries(parseTlv(payload).map(part => [part.tag, part.value]))

describe('EMV QRIS', () => {
  it('computes CRC16-CCITT-FALSE (standard check value)', () => {
    expect(crc16('123456789')).toBe(0x29b1)
  })

  it('inserts the amount in tag order, makes the code dynamic, and recomputes the CRC', () => {
    const dynamic = buildDynamicQris(STATIC_QRIS, 65050)
    const values = tags(dynamic)
    expect(values['54']).toBe('65050')
    expect(values['01']).toBe('12')
    expect(values['59']).toBe('WARUNG BAROKAH')
    expect(crcHex(dynamic.slice(0, -4))).toBe(dynamic.slice(-4))
    const order = parseTlv(dynamic).map(part => part.tag)
    expect(order.indexOf('53')).toBeLessThan(order.indexOf('54'))
    expect(order.indexOf('54')).toBeLessThan(order.indexOf('55'))
  })

  it('replaces an existing amount whose length changes', () => {
    const body = tlv('00', '01') + tlv('01', '11') + tlv('26', tlv('00', 'ID.CO.QRIS.WWW')) + tlv('53', '360') + tlv('54', '1000') + tlv('59', 'A') + '6304'
    const dynamic = buildDynamicQris(body + crcHex(body), 297123)
    expect(tags(dynamic)['54']).toBe('297123')
    expect(crcHex(dynamic.slice(0, -4))).toBe(dynamic.slice(-4))
  })

  it('accepts a valid static payload and explains what is wrong with a broken one', () => {
    expect(inspectStaticQris(STATIC_QRIS)).toEqual({ merchantName: 'WARUNG BAROKAH', city: 'JAKARTA' })
    expect(inspectStaticQris(STATIC_QRIS.slice(0, -1) + (STATIC_QRIS.endsWith('0') ? '1' : '0'))).toHaveProperty('error')
    expect(inspectStaticQris(STATIC_QRIS.slice(0, 30))).toHaveProperty('error')
    expect(inspectStaticQris('hello')).toHaveProperty('error')
  })
})
