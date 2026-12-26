// Area Pembeli (SPEC 11), Durable Object only: sign-in codes by email, buyer sessions, and what a buyer may see and
// download. Codes and sessions are stored as hashes only; the attempt limits are the starter's (`reserveAttemptKeys`).
import { reserveAttemptKeys, sessionHash } from '@/features/auth/server'
import { BUYER_ATTEMPTS, BUYER_LIMITS, BUYER_MESSAGES, type BuyerArea, type BuyerOrder } from './buyer'
import { queueBuyerCode } from './emails'
import { mailTrouble } from './mail-state'
import type { OrderStatus } from './order'
import type { ReviewInput } from './review'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>
type Failure = { ok: false; error: string; status: 401 | 429 }
const MINUTE = 60_000
const DAY = 86_400_000

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
const codeHash = async (email: string, code: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`kios-buyer:${email}:${code}`))))

/** A uniformly random 6-digit code. */
function newCode(): string {
  for (;;) {
    const n = crypto.getRandomValues(new Uint32Array(1))[0]!
    if (n < 4_294_000_000) return String(n % 1_000_000).padStart(6, '0')
  }
}

/** "Kirim kode": answers the same whether or not the email has an order; only one with an order gets mail (TC-17).
 * While the shop's mail fails, everyone is told so (TC-73). */
export async function requestCode(storage: Storage, email: string, clientKey: string): Promise<{ ok: true; value: { message: string } } | Failure> {
  const code = newCode()
  const hash = await codeHash(email, code)
  return storage.transactionSync(() => {
    const { sql } = storage
    const limited = reserveAttemptKeys(sql, [[`kios-code:${clientKey}`, BUYER_ATTEMPTS.codeClient], [`kios-code-email:${email}`, BUYER_ATTEMPTS.codeEmail]])
    if (limited) return { ok: false as const, error: limited.error, status: 429 as const }
    const now = Date.now()
    sql.exec('DELETE FROM kios_buyer_codes WHERE expires_at <= ?', now)
    if (sql.exec('SELECT 1 FROM kios_orders WHERE email = ? LIMIT 1', email).toArray().length) {
      // A new code replaces the previous one, and its wrong tries.
      sql.exec(`INSERT INTO kios_buyer_codes (email, code_hash, tries, expires_at) VALUES (?, ?, 0, ?)
        ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, tries = 0, expires_at = excluded.expires_at`, email, hash, now + BUYER_LIMITS.codeMinutes * MINUTE)
      queueBuyerCode(sql, email, code, BUYER_LIMITS.codeMinutes)
    }
    return { ok: true as const, value: { message: mailTrouble(sql, now, true) ? BUYER_MESSAGES.trouble : BUYER_MESSAGES.sent } }
  })
}

/** "Masuk": a right code opens a 30-day session and is used up; 5 wrong tries end the code (TC-18). */
export async function signIn(storage: Storage, email: string, code: string, clientKey: string): Promise<{ ok: true; token: string } | Failure> {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)))
  const [given, tokenHash] = await Promise.all([codeHash(email, code), sessionHash(token)])
  return storage.transactionSync(() => {
    const { sql } = storage
    const limited = reserveAttemptKeys(sql, [[`kios-signin:${clientKey}`, BUYER_ATTEMPTS.signInClient]])
    if (limited) return { ok: false as const, error: limited.error, status: 429 as const }
    const now = Date.now()
    const wrong = { ok: false as const, error: BUYER_MESSAGES.code, status: 401 as const }
    const row = sql.exec<{ code_hash: string; tries: number; expires_at: number }>('SELECT code_hash, tries, expires_at FROM kios_buyer_codes WHERE email = ?', email).toArray()[0]
    if (!row || row.expires_at <= now || row.tries >= BUYER_LIMITS.codeTries) return wrong
    if (row.code_hash !== given) {
      if (row.tries + 1 >= BUYER_LIMITS.codeTries) sql.exec('DELETE FROM kios_buyer_codes WHERE email = ?', email)
      else sql.exec('UPDATE kios_buyer_codes SET tries = tries + 1 WHERE email = ?', email)
      return wrong
    }
    sql.exec('DELETE FROM kios_buyer_codes WHERE email = ?', email)
    sql.exec('DELETE FROM kios_buyer_sessions WHERE expires_at <= ?', now)
    sql.exec('INSERT INTO kios_buyer_sessions (hash, email, created_at, expires_at) VALUES (?, ?, ?, ?)', tokenHash!, email, now, now + BUYER_LIMITS.sessionDays * DAY)
    return { ok: true as const, token }
  })
}

export function signOut(sql: SqlStorage, hash: string | null) {
  if (hash) sql.exec('DELETE FROM kios_buyer_sessions WHERE hash = ?', hash)
  return { ok: true }
}

/** The session's email, or null for none or an expired one. */
export function buyerEmail(sql: SqlStorage, hash: string | null): string | null {
  if (!hash) return null
  return sql.exec<{ email: string }>('SELECT email FROM kios_buyer_sessions WHERE hash = ? AND expires_at > ?', hash, Date.now()).toArray()[0]?.email ?? null
}

type OrderDb = { id: number; number: string; name: string; secret: string; status: OrderStatus; total: number; created_at: number; paid_at: number | null }
type ItemDb = { order_id: number; product_id: number; title: string; quantity: number; success_message: string; code: string; show_reviews: number }
type AddonDb = { order_id: number; addon_id: number; product_id: number; name: string; description: string }
type FileDb = { id: number; product_id: number; kind: 'upload' | 'link'; name: string; url: string | null; size: number | null }

/** "Pembelian Saya": the session's paid orders with their products' files and links, and its unpaid orders (TC-19). */
export function buyerArea(sql: SqlStorage, hash: string | null): BuyerArea | null {
  const email = buyerEmail(sql, hash)
  if (!email) return null
  const orders = sql.exec<OrderDb>(`SELECT id, number, name, secret, status, total, created_at, paid_at FROM kios_orders
    WHERE email = ? AND status IN ('paid', 'pending', 'reported') ORDER BY created_at DESC LIMIT 200`, email).toArray()
  const ids = JSON.stringify(orders.map((o) => o.id))
  const items = sql.exec<ItemDb>(`SELECT i.order_id, i.product_id, i.title, i.quantity, p.success_message, p.code, p.show_reviews FROM kios_order_items i
    JOIN kios_products p ON p.id = i.product_id WHERE i.order_id IN (SELECT value FROM json_each(?)) ORDER BY i.id`, ids).toArray()
  const paidProducts = JSON.stringify([...new Set(items.filter((i) => orders.find((o) => o.id === i.order_id)?.status === 'paid').map((i) => i.product_id))])
  const files = sql.exec<FileDb>(`SELECT id, product_id, kind, name, url, size FROM kios_product_files
    WHERE product_id IN (SELECT value FROM json_each(?)) ORDER BY product_id, position`, paidProducts).toArray()
  const paidIds = JSON.stringify(orders.filter((o) => o.status === 'paid').map((o) => o.id))
  const addons = sql.exec<AddonDb>(`SELECT x.order_id, x.addon_id, a.product_id, x.name, a.description FROM kios_order_addons x
    JOIN kios_product_addons a ON a.id = x.addon_id WHERE x.order_id IN (SELECT value FROM json_each(?)) ORDER BY a.position, a.id`, paidIds).toArray()
  const addonFiles = addons.length ? sql.exec<Omit<FileDb, 'product_id'> & { addon_id: number }>(`SELECT id, addon_id, kind, name, url, size FROM kios_addon_files
    WHERE addon_id IN (SELECT value FROM json_each(?)) ORDER BY addon_id, position`, JSON.stringify([...new Set(addons.map((a) => a.addon_id))])).toArray() : []
  const written = new Map(sql.exec<ReviewInput & { product_id: number }>('SELECT product_id, rating, body, name FROM kios_reviews WHERE email = ? AND product_id IN (SELECT value FROM json_each(?))', email, paidProducts)
    .toArray().map(({ product_id, ...review }) => [product_id, review]))
  const fileView = (f: Omit<FileDb, 'product_id'>) => ({ id: f.id, kind: f.kind, name: f.name, url: f.kind === 'link' ? f.url : null, size: f.size })
  const view = (o: OrderDb): BuyerOrder => ({
    number: o.number, name: o.name, status: o.status, total: o.total, createdAt: o.created_at, paidAt: o.paid_at, url: `/pesanan/${o.number}?s=${o.secret}`,
    products: items.filter((i) => i.order_id === o.id).map((i) => ({
      reviewCode: o.status === 'paid' && i.show_reviews ? i.code : null, review: written.get(i.product_id) ?? null,
      title: i.title, quantity: i.quantity, successMessage: o.status === 'paid' ? i.success_message : '',
      files: o.status === 'paid' ? files.filter((f) => f.product_id === i.product_id).map(fileView) : [],
      addons: addons.filter((a) => a.order_id === o.id && a.product_id === i.product_id)
        .map((a) => ({ name: a.name, description: a.description, files: addonFiles.filter((f) => f.addon_id === a.addon_id).map(fileView) })),
    })),
  })
  return { email, paid: orders.filter((o) => o.status === 'paid').map(view), unpaid: orders.filter((o) => o.status !== 'paid').map(view) }
}

/** An uploaded file's R2 key and name, only for a session whose email has a paid order with its product (TC-19). */
export function buyerFile(sql: SqlStorage, hash: string | null, fileId: number): { key: string; name: string } | null {
  const email = buyerEmail(sql, hash)
  if (!email) return null
  return sql.exec<{ key: string; name: string }>(`SELECT f.file_key AS key, f.name FROM kios_product_files f
    WHERE f.id = ? AND f.kind = 'upload' AND f.file_key IS NOT NULL AND EXISTS (
      SELECT 1 FROM kios_order_items i JOIN kios_orders o ON o.id = i.order_id WHERE i.product_id = f.product_id AND o.email = ? AND o.status = 'paid')`,
  fileId, email).toArray()[0] ?? null
}

/** An add-on's uploaded file, only for a session whose email has a paid order with that add-on (SPEC 18, TC-34). */
export function buyerAddonFile(sql: SqlStorage, hash: string | null, fileId: number): { key: string; name: string } | null {
  const email = buyerEmail(sql, hash)
  if (!email) return null
  return sql.exec<{ key: string; name: string }>(`SELECT f.file_key AS key, f.name FROM kios_addon_files f
    WHERE f.id = ? AND f.kind = 'upload' AND f.file_key IS NOT NULL AND EXISTS (
      SELECT 1 FROM kios_order_addons x JOIN kios_orders o ON o.id = x.order_id WHERE x.addon_id = f.addon_id AND o.email = ? AND o.status = 'paid')`,
  fileId, email).toArray()[0] ?? null
}
