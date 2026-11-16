import { describe, expect, it } from 'vitest'
import { buildDynamicQris, inspectStaticQris, parseTlv } from '@/features/gb/qris/emv'
import { call } from '../../../tests/helpers'

const decode = (html: string) => html.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

describe('/panduan', () => {
  it('is public and uses the host it is served from in every example', async () => {
    const response = await call('/panduan', { headers: { Origin: '' } })
    expect(response.status).toBe(200)
    const html = decode(await response.text())
    expect(html).toContain('BASE_URL="http://example.com"')
    expect(html).toContain("const BASE_URL = 'http://example.com'")
    expect(html).toContain('ke <code>example.com</code>')
    for (const id of ['persiapan', 'tagihan', 'status', 'callback', 'kriskris']) expect(html).toContain(`id="${id}"`)
  })

  it('shows a consistent example: a valid dynamic QRIS for amount = base + code', async () => {
    const html = decode(await (await call('/panduan')).text())
    const qr = html.match(/"qr_payload": "([^"]+)"/)![1]!
    const amount = Number(html.match(/"amount": (\d+)/)![1])
    const base = Number(html.match(/"base_amount": (\d+)/)![1])
    const code = Number(html.match(/"unique_code": (\d+)/)![1])
    expect(amount).toBe(base + code)
    expect(parseTlv(qr).find(part => part.tag === '54')?.value).toBe(String(amount))
    // Rebuilding with the same amount gives the same payload, so its CRC is the recomputed one.
    const staticPayload = parseTlv(qr).filter(p => p.tag !== '54' && p.tag !== '63').map(p => p.tag === '01' ? { ...p, value: '11' } : p)
    expect(buildDynamicQris(staticPayload.map(p => p.tag + String(p.value.length).padStart(2, '0') + p.value).join('') + '63040000', amount)).toBe(qr)
    expect('error' in inspectStaticQris(qr)).toBe(false)
  })
})
