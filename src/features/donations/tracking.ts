// Optional, consent-aware tracking (INVENTORY 2.17, 14.1–14.3; PLAN phase 8 item 4). Runs inside the Durable Object.
//
// Three rules shape this file:
// - A campaign's ids are an override of the institution's, resolved here, so a page never invents one.
// - The browser loads nothing before consent; the ids themselves are not secret (they end up in the page's HTML), but
//   the Conversions API token is: it lives in a private setting and never leaves the Worker.
// - The conversion event is sent from the server, with the event id the browser generated when the donor started the
//   checkout (stored on the donation). A second confirmation of the same donation reuses that id, so Meta and TikTok
//   dedupe instead of counting the same gift twice; a reversal is never reported as a conversion.
//
// Nothing else about a donation is sent: no name, no contact, no prayer, no invoice number, no proof and no document.
import { getSetting } from '@/features/settings/read'
import { enqueueJob, fenceOf, type Job, type JobKind, type JobResult } from './jobs'
import type { EffectsEnv } from './media'
import { fromSqlMoney } from './money'

type Storage = Pick<DurableObjectStorage, 'sql'>

/** A Meta-style id: digits only, which is what Events Manager hands out. */
export const isMetaPixelId = (value: string): boolean => /^\d{6,20}$/.test(value)

/** A TikTok pixel id: letters, digits and dashes (`CXXXXXXXXXXXXXXX`). */
export const isTiktokPixelId = (value: string): boolean => /^[A-Za-z0-9-]{6,32}$/.test(value)

/** A Tag Manager container id: `GTM-XXXXXXX`. */
export const isGtmId = (value: string): boolean => /^GTM-[A-Z0-9]{4,12}$/.test(value)

/** What a public page may know about tracking: the ids, and whether consent must be asked first. Never the token. */
export type PublicTracking = {
  metaPixelId: string
  tiktokPixelId: string
  gtmId: string
  /** Whether a visitor must accept before any tag loads. */
  consentRequired: boolean
  consentText: string
}

/** The institution-wide ids, cleaned: a typo in a setting must not reach a page as a tag that cannot work. */
export function institutionTracking(sql: SqlStorage): PublicTracking {
  const meta = String(getSetting(sql, 'donations.metaPixelId') ?? '').trim()
  const tiktok = String(getSetting(sql, 'donations.tiktokPixelId') ?? '').trim()
  const gtm = String(getSetting(sql, 'donations.gtmId') ?? '').trim().toUpperCase()
  return {
    metaPixelId: isMetaPixelId(meta) ? meta : '',
    tiktokPixelId: isTiktokPixelId(tiktok) ? tiktok : '',
    gtmId: isGtmId(gtm) ? gtm : '',
    consentRequired: getSetting(sql, 'donations.trackingConsent') !== false,
    consentText: String(getSetting(sql, 'donations.trackingConsentText') ?? ''),
  }
}

/**
 * The tracking a public page of one campaign actually uses: its own ids where it has them, the institution's
 * elsewhere; a campaign whose `tracking_enabled` is 0 is off entirely, whatever the institution says. A null column
 * means "follow the institution", exactly like the page options and the distribution.
 */
export function trackingOf(sql: SqlStorage, campaignId: number | null): PublicTracking {
  const base = institutionTracking(sql)
  if (campaignId === null) return base
  const row = sql.exec<{ meta_pixel_id: string; tiktok_pixel_id: string; gtm_id: string; tracking_enabled: number | null }>(
    'SELECT meta_pixel_id, tiktok_pixel_id, gtm_id, tracking_enabled FROM donations_campaigns WHERE id = ?', campaignId).toArray()[0]
  if (!row) return base
  if (row.tracking_enabled === 0) return { ...base, metaPixelId: '', tiktokPixelId: '', gtmId: '' }
  const meta = row.meta_pixel_id.trim()
  const tiktok = row.tiktok_pixel_id.trim()
  const gtm = row.gtm_id.trim().toUpperCase()
  return {
    metaPixelId: isMetaPixelId(meta) ? meta : base.metaPixelId,
    tiktokPixelId: isTiktokPixelId(tiktok) ? tiktok : base.tiktokPixelId,
    gtmId: isGtmId(gtm) ? gtm : base.gtmId,
    consentRequired: base.consentRequired,
    consentText: base.consentText,
  }
}

/** What a conversion needs: the campaign's pixel, the donation's money, and nothing about the donor. */
export type Conversion = {
  donationId: number
  eventId: string
  currency: 'IDR' | 'MYR'
  /** The principal as the tags want it: a plain number of the currency's units (150000, 12.5). */
  value: number
  campaignTitle: string
  paidAt: number
  metaPixelId: string
  tiktokPixelId: string
  metaToken: string
  metaTestCode: string
}

const CONVERSION_COLUMNS = `
  d.id AS donation_id, d.event_id, d.currency, CAST(d.principal AS TEXT) AS principal, d.paid_at,
  c.title AS campaign_title, c.meta_pixel_id, c.tiktok_pixel_id`

/**
 * The Conversion API push (PLAN phase 8 item 4). One job per paid donation, keyed by the donation so a repeated
 * confirmation cannot enqueue a second one. External work: it runs only with the effects flag on and the dispatch not
 * paused, and it is repeatable because the event id makes a retry a duplicate rather than a second conversion.
 */
export const CONVERSION_PUSH: JobKind = {
  name: 'tracking.conversion',
  effect: 'external',
  repeatable: true,
  async run(job: Job, { sql }): Promise<JobResult> {
    const conversion = conversionByDonation(sql, Number(job.entity))
    if (!conversion) return { done: true }
    // Only Meta has a server-side API here (INVENTORY 14.1); a TikTok pixel is the browser's own (14.2), so this job
    // has nothing to send for it.
    if (!conversion.metaPixelId || !conversion.metaToken) return { done: true, ref: 'none' }
    const failure = await pushMeta(conversion)
    if (failure) return { retry: failure }
    return { done: true, ref: 'meta' }
  },
}

/** Reads one donation as a conversion: its money and its campaign's pixels, never the donor. */
export function conversionByDonation(sql: SqlStorage, donationId: number): Conversion | null {
  if (!Number.isSafeInteger(donationId) || donationId <= 0) return null
  const row = sql.exec<{ donation_id: number; event_id: string; currency: 'IDR' | 'MYR'; principal: string; paid_at: number | null; campaign_title: string; meta_pixel_id: string; tiktok_pixel_id: string; status: string; campaign_id: number }>(
    `SELECT ${CONVERSION_COLUMNS}, d.status, d.campaign_id
     FROM donations_donations AS d JOIN donations_campaigns AS c ON c.id = d.campaign_id
     WHERE d.id = ?`, donationId).toArray()[0]
  if (!row || row.status !== 'paid' || row.paid_at === null) return null
  const ids = trackingOf(sql, row.campaign_id)
  const token = String(getSetting(sql, 'donations.metaCapiToken') ?? '').trim()
  const testCode = String(getSetting(sql, 'donations.metaCapiTestCode') ?? '').trim()
  const currency = row.currency
  const units = fromSqlMoney(row.principal)! as bigint
  const value = Number(units) / 10 ** (currency === 'MYR' ? 2 : 0)
  return {
    donationId: row.donation_id,
    // An old donation without a stored id still gets a stable one: the job retries with the same id and dedupes.
    eventId: row.event_id || `donation-${row.donation_id}`,
    currency,
    value,
    campaignTitle: row.campaign_title,
    paidAt: row.paid_at,
    metaPixelId: ids.metaPixelId,
    tiktokPixelId: ids.tiktokPixelId,
    metaToken: token,
    metaTestCode: testCode,
  }
}

/** Queues the conversion of a paid donation, inside the settlement's own transaction. */
export function enqueueConversion(storage: Storage & Pick<DurableObjectStorage, 'transactionSync' | 'setAlarm' | 'deleteAlarm'>, env: EffectsEnv, donationId: number, now = Date.now()): void {
  enqueueJob(storage, fenceOf(storage.sql, env), CONVERSION_PUSH, { key: `conversion:${donationId}`, dueAt: now, entity: String(donationId) }, now)
}

/**
 * The tracking a public page may load: the campaign's override of the institution's ids, where an empty id means "this tag
 * is off". Looked up by slug, so a route can only ask about a campaign by its public address; an unknown slug answers the
 * institution's ids, like the listing page does.
 */
export function publicTracking(sql: SqlStorage, slug: string | null): PublicTracking {
  const campaignId = slug && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length <= 60
    ? sql.exec<{ id: number }>(
      `SELECT id FROM donations_campaigns WHERE slug = ?
       UNION ALL SELECT campaign_id AS id FROM donations_campaign_slugs WHERE slug = ?`, slug, slug).toArray()[0]?.id ?? null
    : null
  return trackingOf(sql, campaignId)
}

/** The Meta Conversions API call: value and currency only, with the event id the browser already used. */
async function pushMeta(conversion: Conversion): Promise<string | null> {
  const body = {
    data: [{
      event_name: 'Purchase',
      event_time: Math.floor(conversion.paidAt / 1000),
      event_id: conversion.eventId,
      action_source: 'website',
      custom_data: { currency: conversion.currency, value: conversion.value, content_name: conversion.campaignTitle },
    }],
  }
  const query = new URLSearchParams({ access_token: conversion.metaToken })
  if (conversion.metaTestCode) query.set('test_event_code', conversion.metaTestCode)
  const response = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(conversion.metaPixelId)}/events?${query}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => null)
  if (!response) return 'Jaringan ke Meta gagal.'
  if (response.ok) return null
  // A refused token or pixel will not fix itself; a 5xx or a rate limit will.
  if (response.status >= 500 || response.status === 429) return `Meta menjawab ${response.status}.`
  return null
}

