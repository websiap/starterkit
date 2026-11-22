// The checkout (docs/donations/DESIGN.md §4.1, INVENTORY 4.1–4.5): one transaction that validates the campaign
// state and the donor's input, computes the amounts from the form's own arithmetic, assigns CS, allocates a
// manual-transfer unique code, and creates the donation with its immutable item/pricing snapshots, the private
// invoice capability and the work intent that later releases the allocation. Idempotent: the browser keeps one
// high-entropy key across retries; the same key with the same intent returns the same donation, the same key with
// a different intent is a conflict. Runs inside the Durable Object; everything that decides a write happens inside
// one `transactionSync` — the only awaited work is deriving the capability token from the key, which depends on no
// database state.
import { enqueueJob, fenceOf, type Fence } from './jobs'
import { UNIQUE_ALLOCATION_RELEASE } from './payments'
import { FOLLOWUP_SCAN } from './followup'
import { pickAssignee } from './assignment'
import { formOf } from './forms'
import { computeVariant, belowNisabMessage, type VariantAnswer } from './form-meta'
import { donationDonor, checkoutInput, type CheckoutDonation, type CheckoutInput, type CheckoutResult, type DonationDonor, type DomainError } from './contract'
import { formatAmount, fromSqlMoney, toSqlMoney, type Currency } from './money'
import { CAPABILITY_TTL } from './capability'
import { taskForNewDonation } from './tasks'
import { gate, spamRules, verifyTurnstile } from './security'
import { dateIn, timezoneOf } from './region'


type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync' | 'setAlarm' | 'deleteAlarm'>

/** How long a unique-code allocation holds its amount before the release job frees the code again (the legacy
 *  window: codes "used in the last 2 days" were taken). A paid donation keeps its code for good. */
export const ALLOCATION_TTL = 48 * 60 * 60 * 1000
/** How long the private invoice capability the checkout mints stays valid before slice 4's renewal. */
// The capability's lifetime lives with its rules in invoice.ts.

const badInput = (error: string): DomainError => ({ error, status: 400 })
const conflict = (error: string): DomainError => ({ error, status: 409 })

/** The invoice id donors see (DESIGN §3: outward identifiers are unique but never authorization secrets). */
const newInvoice = (): string => {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return 'DJ-' + [...bytes].map(byte => alphabet[byte % 32]).join('')
}

/** The private invoice capability token: derived from the idempotency key with the auth pepper, so a retried
 *  request that lost its response gets the same token back while the database keeps only its SHA-256 hash. */
async function capabilityToken(pepper: string, key: string): Promise<{ token: string; hash: string }> {
  const hmac = await crypto.subtle.importKey('raw', new TextEncoder().encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const tokenBytes = await crypto.subtle.sign('HMAC', hmac, new TextEncoder().encode(`donations-invoice-capability:${key}`))
  const token = [...new Uint8Array(tokenBytes)].map(byte => byte.toString(16).padStart(2, '0')).join('')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return { token, hash: [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('') }
}

export type DeviceData = { ip: string; os: string; browser: string; kind: '' | 'mobile' | 'desktop' }

/** The request's device data (INVENTORY 4.5): length-limited, private, never an identity. Pure. */
export function deviceOf(userAgent: string, ip: string): DeviceData {
  const ua = userAgent.slice(0, 300)
  const os = /Windows/i.test(ua) ? 'Windows' : /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS'
    : /Mac OS X|Macintosh/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : ''
  const browser = /Edg\//i.test(ua) ? 'Edge' : /SamsungBrowser/i.test(ua) ? 'Samsung Internet' : /OPR\//i.test(ua) ? 'Opera'
    : /Chrome\//i.test(ua) ? 'Chrome' : /Firefox\//i.test(ua) ? 'Firefox' : /Safari\//i.test(ua) ? 'Safari' : ''
  return { ip: ip.slice(0, 45), os: os.slice(0, 40), browser: browser.slice(0, 40), kind: /Mobi|Android|iPhone/i.test(ua) ? 'mobile' : ua ? 'desktop' : '' }
}

/** The donation row as stored, with money back in stored units. */
type DonationRow = {
  id: number; invoice: string; campaign_id: number; form_type: string; form_version: number
  salutation: string; name: string; whatsapp: string; email: string; anonim: number; prayer: string
  currency: 'IDR' | 'MYR'; principal: string; unique_code: number | null; payable: string
  bank_label: string | null; bank_number: string | null; bank_holder: string | null
  status: 'pending' | 'expired' | 'paid' | 'reversed'; created_at: number
}

const donationOf = (sql: SqlStorage, id: number): CheckoutDonation | null => {
  const row = sql.exec<DonationRow>(
    `SELECT id, invoice, campaign_id, form_type, form_version, salutation, name, whatsapp, email, anonim, prayer,
       currency, principal, unique_code, payable, bank_label, bank_number, bank_holder, status, created_at
     FROM donations_donations WHERE id = ?`, id).toArray()[0]
  if (!row) return null
  const currency = row.currency
  const items = sql.exec<{ label: string; qty: number; unit: string; total: string }>(
    'SELECT label, qty, unit, total FROM donations_donation_items WHERE donation_id = ? ORDER BY id', id).toArray()
    .map(item => ({ label: item.label, qty: item.qty, unit: formatAmount(fromSqlMoney(item.unit)!, currency), total: formatAmount(fromSqlMoney(item.total)!, currency) }))
  return {
    invoice: row.invoice, status: row.status, currency,
    principal: formatAmount(fromSqlMoney(row.principal)!, currency),
    uniqueCode: row.unique_code,
    payable: formatAmount(fromSqlMoney(row.payable)!, currency),
    bank: row.bank_label === null ? null : { label: row.bank_label, number: row.bank_number!, holder: row.bank_holder! },
    items, createdAt: row.created_at,
  }
}

/** The intent this request is: the canonical JSON of everything the donor asked for, in a fixed key order. Two
 *  submissions with the same key and the same intent string are the same donation; a differing string is a
 *  conflict. Pure. */
const intentOf = (input: CheckoutInput, donor: DonationDonor, currency: Currency): string => {
  const answers = Object.fromEntries(Object.entries(donor.answers).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  return JSON.stringify({
    campaignId: input.campaignId, answer: input.answer satisfies VariantAnswer,
    donor: { ...donor, answers }, bankAccountId: input.bankAccountId, referralCode: input.referralCode,
  })
}

/** Picks the manual-transfer bank account the donation asks for: the donor's choice when valid, else the only
 *  active account. Null with an error when manual transfer is not available or the choice is ambiguous. */
function bankOf(sql: SqlStorage, chosen: number | null): { bank: { id: number; label: string; number: string; holder: string } } | { error: DomainError } {
  const accounts = sql.exec<{ id: number; label: string; number: string; holder: string }>(
    'SELECT id, label, number, holder FROM donations_payment_accounts WHERE active = 1 ORDER BY id').toArray()
  if (!accounts.length) return { error: conflict('Transfer bank sedang tidak tersedia. Hubungi kami.') }
  if (chosen === null) {
    if (accounts.length > 1) return { error: badInput('Pilih rekening tujuan transfer.') }
    return { bank: accounts[0]! }
  }
  const bank = accounts.find(account => account.id === chosen)
  return bank ? { bank } : { error: badInput('Pilih rekening tujuan transfer.') }
}

/**
 * Allocates the random unique code (INVENTORY 4.2): the lowest surcharge in the campaign's range whose payable
 * amount (principal + code) is not an active allocation of this bank account and currency. Transactional by the
 * caller; exhaustion is a visible error, never a collision fallback (DESIGN §4).
 */
function allocateCode(sql: SqlStorage, bankId: number, currency: Currency, principal: bigint, min: number, max: number, now: number): { code: number; payable: bigint; expiresAt: number } | { error: DomainError } {
  const low = principal + BigInt(min)
  const high = principal + BigInt(max)
  const taken = sql.exec<{ payable: string }>(
    'SELECT payable FROM donations_unique_allocations WHERE bank_account_id = ? AND currency = ? AND released_at IS NULL AND payable >= ? AND payable <= ?',
    bankId, currency, toSqlMoney(low), toSqlMoney(high)).toArray()
    .map(row => fromSqlMoney(row.payable)!)
  for (let code = min; code <= max; code++) {
    if (!taken.includes(principal + BigInt(code))) {
      return { code, payable: principal + BigInt(code), expiresAt: now + ALLOCATION_TTL }
    }
  }
  return { error: conflict('Kode unik untuk rekening ini pada jumlah ini sedang habis. Coba jumlah lain, atau pilih cara bayar lain.') }
}

/** The checkout proper. Returns the created (or replayed) donation and the invoice capability token. */
export async function checkout(storage: Storage, env: Pick<Cloudflare.Env, 'AUTH_PEPPER' | 'DONATIONS_EFFECTS_ENABLED'>, value: unknown, device: DeviceData, userId: number | null): Promise<CheckoutResult | DomainError> {
  const input = checkoutInput(value)
  if (!input) return badInput('Input donasi tidak valid.')
  const { token, hash: tokenHash } = await capabilityToken(env.AUTH_PEPPER, input.key)
  const now = Date.now()
  const sql = storage.sql

  // Turnstile is verified before the transaction, against Cloudflare, with the private secret: the page's widget says
  // nothing on its own. An invalid or expired token is a refusal here, not a flag on the row (INVENTORY 16.5).
  const rules = spamRules(sql)
  if (rules.turnstileSecret) {
    const passed = await verifyTurnstile(rules, typeof (value as { turnstile?: unknown })?.turnstile === 'string' ? (value as { turnstile: string }).turnstile : '', device.ip)
    if (!passed.ok) return { error: 'Verifikasi keamanan gagal atau kedaluwarsa. Muat ulang halaman lalu coba lagi.', status: 400 }
  }

  const result = storage.transactionSync((): CheckoutResult | DomainError => {
    const campaign = sql.exec<{ id: number; status: string; currency: 'IDR' | 'MYR'; deadline: string | null; unique_code_mode: 'off' | 'fixed' | 'random'; unique_code_fixed: number | null; unique_code_min: number | null; unique_code_max: number | null }>(
      'SELECT id, status, currency, deadline, unique_code_mode, unique_code_fixed, unique_code_min, unique_code_max FROM donations_campaigns WHERE id = ?', input.campaignId).toArray()[0]
    if (!campaign || campaign.status === 'draft' || campaign.status === 'review') return { error: 'Kampanye tidak ditemukan.', status: 404 }
    if (campaign.status === 'archived') return conflict('Kampanye ini sudah berakhir dan tidak lagi menerima donasi.')
    if (campaign.deadline && campaign.deadline < dateIn(Date.now(), timezoneOf(sql))) {
      return conflict('Kampanye ini sudah melewati batas waktunya.')
    }
    const currency = campaign.currency

    // A retried submission with the same key returns the donation it already created — or conflicts when the
    // retried body differs from what the key first created.
    const replay = sql.exec<{ id: number; intent: string }>(
      'SELECT id, intent FROM donations_donations WHERE idempotency_key = ?', input.key).toArray()[0]
    if (replay) {
      const form = formOf(sql, input.campaignId)
      const donor = form ? donationDonor(form, input.donor, { loggedIn: userId !== null, currency }) : null
      if (donor && !('error' in donor) && intentOf(input, donor, currency) === replay.intent) {
        const donation = donationOf(sql, replay.id)
        return donation ? { donation, token } : conflict('Donasi dengan kunci ini tidak ditemukan.')
      }
      return conflict('Kunci idempotensi ini sudah dipakai untuk donasi dengan isi berbeda.')
    }

    const form = formOf(sql, input.campaignId)
    if (!form) return conflict('Formulir donasi kampanye ini belum tersedia.')
    const donor = donationDonor(form, input.donor, { loggedIn: userId !== null, currency })
    if ('error' in donor) return donor

    // A login-required form takes the contact from the party (DESIGN §3): the account's own name and number.
    let contact = donor
    if (form.donor.login) {
      if (userId === null) return { error: 'Masuk untuk berdonasi di formulir ini.', status: 403 }
      const party = sql.exec<{ salutation: string; name: string; whatsapp: string | null; email: string }>(
        'SELECT salutation, name, whatsapp, email FROM donations_parties WHERE user_id = ?', userId).toArray()[0]
      if (!party) return { error: 'Lengkapi profil terlebih dahulu.', status: 409 }
      contact = { ...donor, salutation: party.salutation, name: party.name, whatsapp: party.whatsapp ?? '', email: party.email }
    }

    // The access lists and the spam limits (INVENTORY 16.1–16.3): checked inside the transaction, before anything is
    // written, on the address the request came from and the number the donor gave.
    const gateResult = gate(sql, { ip: device.ip, number: contact.whatsapp, rules, now })
    if ('refuse' in gateResult) return gateResult.refuse

    const variant = computeVariant(form.config, input.answer, currency)
    if (!variant.ok) return badInput(variant.error)
    if (variant.total <= 0n) return badInput(variant.belowNisab ? belowNisabMessage(currency) : 'Nominal donasi masih nol.')

    const bank = bankOf(sql, input.bankAccountId)
    if ('error' in bank) return bank.error

    // The chargeable amounts (DESIGN §4): the form's own arithmetic, the unique-code surcharge, no gateway fee yet.
    const principal = variant.total
    let code: number | null = null
    let payable = principal
    let allocation: { code: number; payable: bigint; expiresAt: number } | null = null
    if (campaign.unique_code_mode === 'fixed') {
      code = campaign.unique_code_fixed
      payable = principal + BigInt(code!)
    } else if (campaign.unique_code_mode === 'random') {
      const picked = allocateCode(sql, bank.bank.id, currency, principal, campaign.unique_code_min ?? 1, campaign.unique_code_max ?? 999, now)
      if ('error' in picked) return picked.error
      allocation = picked
      code = picked.code
      payable = picked.payable
    }

    // CS assignment (INVENTORY 4.3): the weighted pick over the campaign's team, seeded by how many donations the
    // team has already taken, so the counts converge to the weights.
    const members = sql.exec<{ user_id: number; weight: number }>(
      'SELECT user_id, weight FROM donations_campaign_cs WHERE campaign_id = ? ORDER BY user_id', input.campaignId).toArray()
    const assignedRow = sql.exec<{ assigned: number | null }>(
      'SELECT sum(assigned) AS assigned FROM donations_campaign_cs WHERE campaign_id = ?', input.campaignId).toArray()[0]
    const assignee = members.length ? pickAssignee(members.map(member => ({ userId: member.user_id, weight: member.weight })), assignedRow?.assigned ?? 0) : null
    if (assignee !== null) {
      sql.exec('UPDATE donations_campaign_cs SET assigned = assigned + 1 WHERE campaign_id = ? AND user_id = ?', input.campaignId, assignee)
    }

    // The invoice id is outward-only; a collision is re-drawn from fresh randomness, never resolved by mutation.
    let invoice = newInvoice()
    for (let attempt = 0; attempt < 3 && sql.exec<{ taken: number }>('SELECT 1 AS taken FROM donations_donations WHERE invoice = ?', invoice).toArray().length; attempt++) {
      invoice = newInvoice()
    }

    const intent = intentOf(input, donor, currency)
    const donationId = sql.exec<{ id: number }>(
      `INSERT INTO donations_donations (invoice, campaign_id, form_type, form_version, party_id, user_id,
         salutation, name, whatsapp, email, anonim, prayer, currency, principal, unique_code, fee, payable,
         bank_label, bank_number, bank_holder, method, status, assigned_cs, device_ip, device_os, device_browser,
         device_kind, referral_code, utm_source, utm_medium, utm_campaign, utm_term, utm_content, utm_id,
         idempotency_key, intent, event_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '0', ?, ?, ?, ?, 'manual-transfer', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       RETURNING id`,
      invoice, input.campaignId, form.type, form.version,
      userId === null ? null : sql.exec<{ party_id: number | null }>('SELECT id AS party_id FROM donations_parties WHERE user_id = ?', userId).toArray()[0]?.party_id ?? null,
      userId,
      contact.salutation, contact.name, contact.whatsapp, contact.email, donor.anonim ? 1 : 0, donor.prayer,
      currency, toSqlMoney(principal), code, toSqlMoney(payable),
      bank.bank.label, bank.bank.number, bank.bank.holder,
      assignee, device.ip, device.os, device.browser, device.kind, input.referralCode,
      input.utm.source, input.utm.medium, input.utm.campaign, input.utm.term, input.utm.content, input.utm.id,
      input.key, intent, input.eventId, now).one().id

    for (const line of variant.lines) {
      sql.exec('INSERT INTO donations_donation_items (donation_id, label, qty, unit, total) VALUES (?, ?, ?, ?, ?)',
        donationId, line.label, line.qty, toSqlMoney(line.unit), toSqlMoney(line.total))
    }
    for (const [key, value] of Object.entries(donor.answers)) {
      sql.exec('INSERT INTO donations_donation_answers (donation_id, key, value) VALUES (?, ?, ?)', donationId, key, value)
    }
    for (const beneficiary of variant.beneficiaries) {
      sql.exec('INSERT INTO donations_donation_beneficiaries (donation_id, name, share) VALUES (?, ?, ?)',
        donationId, beneficiary.name, beneficiary.share)
    }
    sql.exec('INSERT INTO donations_invoice_capabilities (donation_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)',
      donationId, tokenHash, now + CAPABILITY_TTL, now)
    let allocationId: number | null = null
    if (allocation) {
      allocationId = sql.exec<{ id: number }>(
        `INSERT INTO donations_unique_allocations (donation_id, bank_account_id, currency, code, payable, expires_at)
         VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
        donationId, bank.bank.id, currency, allocation.code, toSqlMoney(allocation.payable), allocation.expiresAt).one().id
    }

    // The work intent that frees the code again when its window passes (payments.ts).
    if (allocationId !== null) {
      const fence: Fence = fenceOf(sql, env)
      enqueueJob(storage, fence, UNIQUE_ALLOCATION_RELEASE, { key: `ualloc:${allocationId}`, dueAt: allocation!.expiresAt, entity: String(allocationId) }, now)
    }

    // The CS's new-donation message is born with the donation, in the same transaction (tasks.ts).
    taskForNewDonation(sql, donationId, now)

    // Under the "review" limit the gift is taken but flagged, so a person looks at it before it settles. The donor is not
    // a staff account, so the entry carries no actor id — only the name the form gave.
    if ('review' in gateResult) {
      sql.exec('INSERT INTO donations_audit (at, actor_user_id, actor_name, action, subject, note) VALUES (?, NULL, ?, ?, ?, ?)',
        now, contact.name, 'donation.spam-review', `donation:${invoice}`, gateResult.review)
    }

    // The daily follow-up scan must exist for the stages to ever fire; the key is tomorrow's WIB day, so this is
    // idempotent across donations and each scan re-arms the one after it (followup.ts).
    {
      const fence: Fence = fenceOf(sql, env)
      const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(now + 86_400_000))
      enqueueJob(storage, fence, FOLLOWUP_SCAN, { key: `followup-scan:${tomorrow}`, dueAt: Date.parse(`${tomorrow}T00:00:00+07:00`) }, now)
    }

    const donation = donationOf(sql, donationId)
    return donation ? { donation, token } : conflict('Donasi tidak bisa dibuat.')
  })
  return result
}
