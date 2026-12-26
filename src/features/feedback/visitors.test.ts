import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { visitorTokenHash } from '@/features/feedback/http'
import { ensureVisitor, findVisitor, SEEN_INTERVAL_MS } from '@/features/feedback/visitors'

const main = () => env.DB.get(env.DB.idFromName('main'))
const sql = <T,>(run: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => run(state.storage.sql))
const token = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

function products(db: SqlStorage) {
  const make = (slug: string) => db.exec<{ id: number }>(`INSERT INTO fb_products (slug, name, position, created_at, updated_at)
    VALUES (?, ?, 1, 0, 0) RETURNING id`, slug, slug).one().id
  return [make('kasir-belugro'), make('tumpiru')] as const
}

describe('visitor tokens', () => {
  it('accept only 43 base64url characters and hash with the product id', async () => {
    const value = token()
    expect(value).toHaveLength(43)
    expect(await visitorTokenHash(1, value)).toMatch(/^[0-9a-f]{64}$/)
    expect(await visitorTokenHash(1, value)).not.toBe(await visitorTokenHash(2, value))
    for (const bad of ['', 'pendek', `${value}x`, `${value.slice(0, 42)}=`, `${value.slice(0, 42)}+`]) expect(await visitorTokenHash(1, bad)).toBeNull()
  })

  it('registers a guest on the first write only, once, and per product', async () => {
    const value = token()
    const [kasir, resto] = await sql(products)
    const kasirHash = (await visitorTokenHash(kasir, value))!
    const restoHash = (await visitorTokenHash(resto, value))!
    const result = await sql(db => {
      const before = findVisitor(db, kasir, kasirHash)
      const first = ensureVisitor(db, kasir, kasirHash, 1000)
      const retried = ensureVisitor(db, kasir, kasirHash, 2000)
      const elsewhere = ensureVisitor(db, resto, restoHash, 3000)
      // The same hash presented to another product counts as no token.
      const crossed = findVisitor(db, resto, kasirHash)
      const counts = db.exec<{ visitors: number; tokens: number }>('SELECT (SELECT COUNT(*) FROM fb_visitors) AS visitors, (SELECT COUNT(*) FROM fb_visitor_tokens) AS tokens').one()
      return { before, first, retried, elsewhere, crossed, counts }
    })
    expect(result.before).toBeNull()
    expect(result.retried).toEqual(result.first)
    expect(result.elsewhere.id).not.toBe(result.first.id)
    expect(result.crossed).toBeNull()
    expect(result.counts).toEqual({ visitors: 2, tokens: 2 })
  })

  it('writes last_seen_at at most hourly', async () => {
    const [kasir] = await sql(products)
    const hash = (await visitorTokenHash(kasir, token()))!
    const seen = await sql(db => {
      const read = () => db.exec<{ seen: number }>('SELECT last_seen_at AS seen FROM fb_visitor_tokens WHERE token_hash = ?', hash).one().seen
      ensureVisitor(db, kasir, hash, 1000)
      ensureVisitor(db, kasir, hash, 1000 + SEEN_INTERVAL_MS - 1)
      const early = read()
      ensureVisitor(db, kasir, hash, 1000 + SEEN_INTERVAL_MS)
      return { early, late: read() }
    })
    expect(seen).toEqual({ early: 1000, late: 1000 + SEEN_INTERVAL_MS })
  })
})
