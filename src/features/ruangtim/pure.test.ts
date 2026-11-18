import { describe, expect, it } from 'vitest'
import { between, MIN_GAP, placeAt, spaced, STEP, tooClose } from './positions'
import { parseRich, plainText, richFromText } from './richtext'

describe('positions', () => {
  it('places between neighbours and at both ends', () => {
    expect(between(null, null)).toBe(STEP)
    expect(between(null, 1024)).toBe(0)
    expect(between(1024, null)).toBe(2048)
    expect(between(1024, 2048)).toBe(1536)
    expect(placeAt([1024, 2048, 3072], 0)).toEqual({ position: 0, renumber: false })
    expect(placeAt([1024, 2048, 3072], 3)).toEqual({ position: 4096, renumber: false })
    expect(placeAt([1024, 2048, 3072], 99)).toEqual({ position: 4096, renumber: false })
    expect(placeAt([], 0)).toEqual({ position: STEP, renumber: false })
  })

  it('renumbers when neighbours are too close', () => {
    expect(tooClose(1, 1 + MIN_GAP)).toBe(true)
    expect(tooClose(1, 2)).toBe(false)
    const result = placeAt([1, 1 + MIN_GAP, 5], 1)
    expect(result.renumber).toBe(true)
    expect(result.position).toBe((spaced(3)[0]! + spaced(3)[1]!) / 2)
  })

  it('keeps halving apart until the renumber point', () => {
    let low = 0
    let high = 1
    let splits = 0
    while (!tooClose(low, high)) { high = between(low, high); splits++ }
    expect(splits).toBeGreaterThan(15)
  })
})

describe('rich text', () => {
  const doc = (...content: unknown[]) => ({ type: 'doc', content })
  const p = (...content: unknown[]) => ({ type: 'paragraph', content })

  it('keeps known nodes and marks, drops unknown attributes, collects mentions', () => {
    const parsed = parseRich(doc(
      { type: 'heading', attrs: { level: 9, onclick: 'x' }, content: [{ type: 'text', text: 'Judul' }] },
      p({ type: 'text', text: 'Halo ', marks: [{ type: 'bold' }] }, { type: 'mention', attrs: { id: '7', label: 'Budi', extra: 1 } }),
      p({ type: 'text', text: 'tautan', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
        { type: 'text', text: ' ok', marks: [{ type: 'link', attrs: { href: 'https://contoh.id/a', target: '_top' } }] }),
    ), 1000)
    expect(parsed?.mentions).toEqual([7])
    expect(parsed?.text).toBe('Judul\nHalo @Budi\ntautan ok')
    expect(parsed?.doc?.content[0]).toEqual({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Judul' }] })
    expect(parsed?.doc?.content[1]?.content?.[1]).toEqual({ type: 'mention', attrs: { id: '7', label: 'Budi' } })
    expect(parsed?.doc?.content[2]?.content).toEqual([{ type: 'text', text: 'tautan' }, { type: 'text', text: ' ok', marks: [{ type: 'link', attrs: { href: 'https://contoh.id/a' } }] }])
  })

  it('refuses unknown nodes, marks, raw strings, and long text', () => {
    expect(parseRich(doc({ type: 'image', attrs: { src: 'x' } }), 100)).toBeNull()
    expect(parseRich(doc(p({ type: 'text', text: 'x', marks: [{ type: 'script' }] })), 100)).toBeNull()
    expect(parseRich('<b>halo</b>', 100)).toBeNull()
    expect(parseRich(doc(p({ type: 'text', text: 'x'.repeat(101) })), 100)).toBeNull()
    expect(parseRich(doc(p({ type: 'mention', attrs: { id: 'abc', label: 'x' } })), 100)).toBeNull()
  })

  it('treats an empty document as no text', () => {
    expect(parseRich(doc(p()), 100)).toEqual({ doc: null, text: '', mentions: [] })
    expect(parseRich(null, 100)).toEqual({ doc: null, text: '', mentions: [] })
  })

  it('makes a document from plain text', () => {
    const made = richFromText('Baris satu\nbaris dua\n\nParagraf dua')
    expect(plainText(made)).toBe('Baris satu\nbaris dua\nParagraf dua')
    expect(parseRich(made, 100)?.doc).toEqual(made)
    expect(richFromText('  ')).toBeNull()
  })
})

describe('company time', async () => {
  const { addDays, dayKey, dueState, fromInputValue, toInputValue, weekday } = await import('./app/format')
  it('converts wall clocks in Indonesian zones', () => {
    const at = fromInputValue('2026-11-20T17:00', 'Asia/Jakarta')!
    expect(new Date(at).toISOString()).toBe('2026-11-20T10:00:00.000Z')
    expect(toInputValue(at, 'Asia/Jakarta')).toBe('2026-11-20T17:00')
    expect(toInputValue(at, 'Asia/Jayapura')).toBe('2026-11-20T19:00')
    expect(dayKey(Date.parse('2026-11-20T18:30:00Z'), 'Asia/Makassar')).toBe('2026-11-21')
    expect(fromInputValue('2026-11-20', 'Asia/Jakarta', 9)).toBe(Date.parse('2026-11-20T02:00:00Z'))
    expect(fromInputValue('', 'Asia/Jakarta')).toBeNull()
  })
  it('walks days and classifies due dates', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(weekday('2026-11-16')).toBe(0) // a Monday
    const now = Date.parse('2026-11-20T03:00:00Z') // 10.00 WIB
    expect(dueState(now - 1, 'Asia/Jakarta', now)).toBe('overdue')
    expect(dueState(Date.parse('2026-11-20T10:00:00Z'), 'Asia/Jakarta', now)).toBe('today')
    expect(dueState(Date.parse('2026-11-22T10:00:00Z'), 'Asia/Jakarta', now)).toBe('soon')
    expect(dueState(Date.parse('2026-12-22T10:00:00Z'), 'Asia/Jakarta', now)).toBe('later')
    expect(dueState(null, 'Asia/Jakarta', now)).toBe('none')
  })
})
