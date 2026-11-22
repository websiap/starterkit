// Reports (docs/donations/DESIGN.md §7, INVENTORY 11): the campaign/global dashboard over the donations already
// recorded — including imported history. Every metric is submission-based (a visit is never a submission), the
// closing rate is paid submissions over all non-trash submissions, and the paid average divides the paid principal
// by the paid count only (the legacy all-submission denominator was wrong and is not repeated). Currencies are
// never mixed: each present currency gets its own section. Day boundaries are WIB (UTC+7, no DST in Indonesia).
// Scope: an administrator sees everything; a CS only the donations assigned to them — the same row scope the
// staff queue uses. Runs inside the Durable Object.
import type { DomainError, ReportBucket, ReportCampaignRow, ReportCsRow, ReportExportPage, ReportExportRow, ReportFilter, ReportSection, ReportView } from './contract'
import { actorOf, signedOut, type Actor } from './accounts'
import { fromSqlMoney, toSqlMoney, type Currency } from './money'

export type { ReportFilter }

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const MAX_DAYS = 366

const WIB = 7 * 3_600_000
const DAY = 86_400_000

/** Epoch milliseconds of WIB midnight for a YYYY-MM-DD day. */
const dayStart = (day: string) => Date.parse(`${day}T00:00:00+07:00`)

/** The WIB day number of a timestamp, and its YYYY-MM-DD label. Shifting by +WIB before the division already
 *  lands the number on the WIB date's UTC midnight, so the label is that date as-is. */
const dayNumberOf = (epochMs: number) => Math.floor((epochMs + WIB) / DAY)
const dayLabel = (dayNumber: number) => new Date(dayNumber * DAY).toISOString().slice(0, 10)

const todayWib = () => dayLabel(dayNumberOf(Date.now()))

/** A real YYYY-MM-DD day: the shape, a parseable instant, and the same day back (so 2026-13-40 fails). */
const isDay = (value: string) => {
  if (!DAY_PATTERN.test(value)) return false
  const start = dayStart(value)
  return Number.isFinite(start) && dayLabel(dayNumberOf(start)) === value
}

/** Parses the route's query into a filter. An error message when a value is malformed; defaults to the last
 *  30 days including today. */
export function reportFilter(query: Record<string, string>): { filter: ReportFilter } | { error: string } {
  const fromDay = query.from ?? ''
  const toDay = query.to ?? ''
  for (const [name, value] of [['from', fromDay], ['to', toDay]] as const) {
    if (value && !isDay(value)) return { error: `Tanggal ${name} tidak valid.` }
  }
  const from = fromDay || dayLabel(dayNumberOf(Date.now()) - 29)
  const to = toDay || todayWib()
  if (dayStart(to) < dayStart(from)) return { error: 'Tanggal akhir sebelum tanggal awal.' }
  if ((dayStart(to) - dayStart(from)) / DAY >= MAX_DAYS) return { error: `Rentang maksimal ${MAX_DAYS} hari.` }
  const idOf = (value: string | undefined) => {
    const id = Number(value)
    return value !== undefined && value !== '' && Number.isSafeInteger(id) && id > 0 ? id : null
  }
  return {
    filter: {
      fromDay: from,
      toDay: to,
      campaignId: idOf(query.kampanye),
      csId: idOf(query.cs),
      fundraiser: (query.fundraiser ?? '').slice(0, 64),
      paidOnly: query.status === 'paid',
    },
  }
}

type Row = {
  campaign_id: number; campaign_title: string; status: string; currency: Currency
  principal: string; unique_code: number | null; payable: string; method: string
  device_kind: string; utm_source: string; utm_medium: string; utm_campaign: string
  assigned_cs: number | null; cs_name: string | null
  created_at: number; paid_at: number | null
}

const TTP_BUCKETS: [string, number][] = [['< 1 jam', 1], ['1–6 jam', 6], ['6–24 jam', 24], ['1–3 hari', 72]]
const METHOD_LABELS: Record<string, string> = { 'manual-transfer': 'Transfer manual' }
const DEVICE_LABELS: Record<string, string> = { mobile: 'Ponsel', desktop: 'Desktop' }

const buckets = (counts: Map<string, number>, labels: Record<string, string>, fallback: string): ReportBucket[] =>
  [...counts].sort((a, b) => b[1] - a[1]).map(([key, count]) => ({ label: labels[key] ?? (key === '' ? fallback : key), count }))

const sum = (values: bigint[]) => values.reduce((total, value) => total + value, 0n)

/** The row scope both the report and the export read: one definition, so the file can never contain a donation the
 *  dashboard (or the staff queue) would not show. An administrator sees everything, a CS only their assignments. */
function scoped(actor: Actor, filter: ReportFilter): { where: string[]; args: unknown[] } {
  const admin = actor.role === 'admin'
  const where = ['d.trashed_at IS NULL', 'd.created_at >= ?', 'd.created_at < ?']
  const args: unknown[] = [dayStart(filter.fromDay), dayStart(filter.toDay) + DAY]
  if (filter.campaignId) { where.push('d.campaign_id = ?'); args.push(filter.campaignId) }
  const csId = admin ? filter.csId : actor.userId
  if (csId) { where.push('d.assigned_cs = ?'); args.push(csId) }
  if (filter.fundraiser) { where.push('d.referral_code = ?'); args.push(filter.fundraiser) }
  if (filter.paidOnly) where.push(`d.status = 'paid'`)
  return { where, args }
}

/** The dashboard: one scoped row read, then everything aggregated per currency in memory. The window is bounded
 *  (≤ 366 days), so the row set stays proportional to the period the viewer asked for. */
export function reportView(sql: SqlStorage, userId: number, filter: ReportFilter): ReportView | DomainError {
  const actor: Actor | null = actorOf(sql, userId)
  if (!actor) return signedOut
  if (actor.role !== 'admin' && actor.cs === null) return { error: 'Halaman ini khusus petugas.', status: 403 }
  const admin = actor.role === 'admin'

  const { where, args } = scoped(actor, filter)

  const rows = sql.exec<Row>(
    `SELECT d.campaign_id, c.title AS campaign_title, d.status, d.currency, d.principal, d.unique_code,
            d.payable, d.method, d.device_kind, d.utm_source, d.utm_medium, d.utm_campaign, d.assigned_cs,
            coalesce(p.name, nullif(u.display_name, ''), u.username) AS cs_name, d.created_at, d.paid_at
     FROM donations_donations AS d
     JOIN donations_campaigns AS c ON c.id = d.campaign_id
     LEFT JOIN users AS u ON u.id = d.assigned_cs
     LEFT JOIN donations_parties AS p ON p.user_id = d.assigned_cs
     WHERE ${where.join(' AND ')}
     ORDER BY d.created_at`, ...args).toArray()

  const fromDayNumber = dayNumberOf(dayStart(filter.fromDay))
  const toDayNumber = dayNumberOf(dayStart(filter.toDay))
  const currencies = [...new Set(rows.map(row => row.currency))].sort()

  const sections = currencies.map((currency): ReportSection => {
    const scoped = rows.filter(row => row.currency === currency)
    const paid = scoped.filter(row => row.status === 'paid')
    const waiting = scoped.filter(row => row.status === 'pending' || row.status === 'expired')
    const paidPrincipal = sum(paid.map(row => fromSqlMoney(row.principal)!))
    const paidUnique = sum(paid.map(row => BigInt(row.unique_code ?? 0)))
    const waitingPayable = sum(waiting.map(row => fromSqlMoney(row.payable)!))
    const settled = paid.filter(row => row.paid_at !== null && row.paid_at >= row.created_at)
    const hours = settled.map(row => (row.paid_at! - row.created_at) / 3_600_000)

    const daily = new Map<number, { principal: bigint; count: number }>()
    for (let day = fromDayNumber; day <= toDayNumber; day++) daily.set(day, { principal: 0n, count: 0 })
    for (const row of settled) {
      const day = daily.get(dayNumberOf(row.paid_at!))
      if (day) { day.principal += fromSqlMoney(row.principal)!; day.count++ }
    }

    const ttp = new Map<string, number>()
    for (const value of hours) {
      const bucket = TTP_BUCKETS.find(([, limit]) => value < limit)
      const label = bucket ? bucket[0] : '> 3 hari'
      ttp.set(label, (ttp.get(label) ?? 0) + 1)
    }

    const methods = new Map<string, number>()
    for (const row of paid) methods.set(row.method, (methods.get(row.method) ?? 0) + 1)

    const devices = new Map<string, number>()
    for (const row of scoped) devices.set(row.device_kind, (devices.get(row.device_kind) ?? 0) + 1)

    // The UTM table: submissions that carried any of source/medium/campaign, grouped by the three. A direct visit
    // (no parameters) is not a "source", so it is left out; visits without a submission are never counted at all.
    const utmRows = new Map<string, { source: string; medium: string; campaign: string; submissions: number; paid: number; principal: bigint }>()
    for (const row of scoped) {
      if (!row.utm_source && !row.utm_medium && !row.utm_campaign) continue
      const groupKey = `${row.utm_source}\u0000${row.utm_medium}\u0000${row.utm_campaign}`
      const entry = utmRows.get(groupKey) ?? { source: row.utm_source, medium: row.utm_medium, campaign: row.utm_campaign, submissions: 0, paid: 0, principal: 0n }
      entry.submissions++
      if (row.status === 'paid') { entry.paid++; entry.principal += fromSqlMoney(row.principal)! }
      utmRows.set(groupKey, entry)
    }
    const utm = [...utmRows.values()]
      .map(entry => ({ ...entry, principal: toSqlMoney(entry.principal) }))
      .sort((a, b) => b.submissions - a.submissions || b.paid - a.paid || a.source.localeCompare(b.source))

    let byCampaign: ReportCampaignRow[] | null = null
    if (filter.campaignId === null) {
      const groups = new Map<number, { title: string; submissions: number; paid: number; principal: bigint }>()
      for (const row of scoped) {
        const entry = groups.get(row.campaign_id) ?? { title: row.campaign_title, submissions: 0, paid: 0, principal: 0n }
        entry.submissions++
        if (row.status === 'paid') { entry.paid++; entry.principal += fromSqlMoney(row.principal)! }
        groups.set(row.campaign_id, entry)
      }
      byCampaign = [...groups.entries()]
        .map(([id, entry]) => ({ id, title: entry.title, submissions: entry.submissions, paid: entry.paid, principal: toSqlMoney(entry.principal) }))
        .sort((a, b) => b.paid - a.paid || a.title.localeCompare(b.title))
    }

    let byCs: ReportCsRow[] | null = null
    if (admin) {
      const groups = new Map<number, { name: string; submissions: number; paid: number; principal: bigint; hours: number[] }>()
      for (const row of scoped) {
        if (row.assigned_cs === null) continue
        const entry = groups.get(row.assigned_cs) ?? { name: row.cs_name ?? '', submissions: 0, paid: 0, principal: 0n, hours: [] }
        entry.submissions++
        if (row.status === 'paid') {
          entry.paid++
          entry.principal += fromSqlMoney(row.principal)!
          if (row.paid_at !== null && row.paid_at >= row.created_at) entry.hours.push((row.paid_at - row.created_at) / 3_600_000)
        }
        groups.set(row.assigned_cs, entry)
      }
      byCs = [...groups.entries()]
        .map(([id, entry]) => ({
          id, name: entry.name, submissions: entry.submissions, paid: entry.paid,
          principal: toSqlMoney(entry.principal),
          hoursToPaid: entry.hours.length ? Math.round(entry.hours.reduce((a, b) => a + b, 0) / entry.hours.length) : null,
        }))
        .sort((a, b) => b.paid - a.paid || a.name.localeCompare(b.name))
    }

    return {
      currency,
      submissions: scoped.length,
      paid: paid.length,
      waiting: waiting.length,
      reversed: scoped.filter(row => row.status === 'reversed').length,
      paidPrincipal: toSqlMoney(paidPrincipal),
      paidUnique: toSqlMoney(paidUnique),
      waitingPayable: toSqlMoney(waitingPayable),
      closingRate: scoped.length ? paid.length / scoped.length : 0,
      averagePaid: toSqlMoney(paid.length ? paidPrincipal / BigInt(paid.length) : 0n),
      daily: [...daily].map(([day, value]) => ({ day: dayLabel(day), principal: toSqlMoney(value.principal), count: value.count })),
      timeToPay: buckets(ttp, {}, '> 3 hari'),
      methods: buckets(methods, METHOD_LABELS, 'Lainnya'),
      devices: buckets(devices, DEVICE_LABELS, 'Tidak diketahui'),
      utm,
      byCampaign,
      byCs,
    }
  })

  const campaigns = admin
    ? sql.exec<{ id: number; title: string }>('SELECT id, title FROM donations_campaigns ORDER BY title').toArray()
    : []
  const staff = admin
    ? sql.exec<{ id: number; name: string }>(
      `SELECT s.user_id AS id, coalesce(p.name, nullif(u.display_name, ''), u.username) AS name
       FROM donations_staff AS s JOIN users AS u ON u.id = s.user_id
       LEFT JOIN donations_parties AS p ON p.user_id = s.user_id ORDER BY name`).toArray()
    : []

  return { from: filter.fromDay, to: filter.toDay, fundraiserAvailable: false, campaigns, staff, sections }
}

/** At most this many rows per export page; the browser asks for the next page until it has them all. */
export const EXPORT_PAGE_LIMIT = 1000

type ExportRow = {
  invoice: string; campaign_title: string; status: string; created_at: number; paid_at: number | null
  name: string; salutation: string; whatsapp: string; email: string; anonim: number; prayer: string
  currency: Currency; principal: string; unique_code: number | null; fee: string; payable: string; method: string
  bank_label: string | null; bank_number: string | null; bank_holder: string | null; cs_name: string | null
  referral_code: string; utm_source: string; utm_medium: string; utm_campaign: string; utm_term: string
  utm_content: string; utm_id: string; device_kind: string; device_os: string
}

/** One page of export rows under the same filter and scope as the report (DESIGN §8): the browser writes the XLSX,
 *  so the Worker only reads what the caller may already see. `total` lets the caller stop paging. */
export function reportExportPage(sql: SqlStorage, userId: number, filter: ReportFilter, offset: unknown, limit: unknown): ReportExportPage | DomainError {
  const actor: Actor | null = actorOf(sql, userId)
  if (!actor) return signedOut
  if (actor.role !== 'admin' && actor.cs === null) return { error: 'Halaman ini khusus petugas.', status: 403 }
  const start = typeof offset === 'number' && Number.isSafeInteger(offset) && offset >= 0 ? offset : 0
  const size = typeof limit === 'number' && Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, EXPORT_PAGE_LIMIT) : EXPORT_PAGE_LIMIT
  const { where, args } = scoped(actor, filter)
  const total = sql.exec<{ total: number }>(
    `SELECT count(*) AS total FROM donations_donations AS d WHERE ${where.join(' AND ')}`, ...args).one().total
  const rows = sql.exec<ExportRow>(
    `SELECT d.invoice, c.title AS campaign_title, d.status, d.created_at, d.paid_at, d.name, d.salutation,
            d.whatsapp, d.email, d.anonim, d.prayer, d.currency, d.principal, d.unique_code, d.fee, d.payable,
            d.method, d.bank_label, d.bank_number, d.bank_holder,
            coalesce(p.name, nullif(u.display_name, ''), u.username) AS cs_name,
            d.referral_code, d.utm_source, d.utm_medium, d.utm_campaign, d.utm_term, d.utm_content, d.utm_id,
            d.device_kind, d.device_os
     FROM donations_donations AS d
     JOIN donations_campaigns AS c ON c.id = d.campaign_id
     LEFT JOIN users AS u ON u.id = d.assigned_cs
     LEFT JOIN donations_parties AS p ON p.user_id = d.assigned_cs
     WHERE ${where.join(' AND ')}
     ORDER BY d.created_at, d.id
     LIMIT ? OFFSET ?`, ...args, size, start).toArray()
  return {
    total,
    rows: rows.map((row): ReportExportRow => ({
      invoice: row.invoice,
      campaign: row.campaign_title,
      status: row.status,
      createdAt: row.created_at,
      paidAt: row.paid_at,
      name: row.name,
      salutation: row.salutation,
      whatsapp: row.whatsapp,
      email: row.email,
      anonim: row.anonim === 1,
      prayer: row.prayer,
      currency: row.currency,
      principal: row.principal,
      uniqueCode: String(row.unique_code ?? 0),
      fee: row.fee,
      payable: row.payable,
      method: row.method,
      bankLabel: row.bank_label ?? '',
      bankNumber: row.bank_number ?? '',
      bankHolder: row.bank_holder ?? '',
      assignedCs: row.cs_name ?? '',
      referralCode: row.referral_code,
      utmSource: row.utm_source,
      utmMedium: row.utm_medium,
      utmCampaign: row.utm_campaign,
      utmTerm: row.utm_term,
      utmContent: row.utm_content,
      utmId: row.utm_id,
      deviceKind: row.device_kind,
      deviceOs: row.device_os,
    })),
  }
}
