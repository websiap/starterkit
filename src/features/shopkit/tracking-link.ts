// Lacak (pure): where a buyer follows a shipment. The shipment's courier text decides: an own courier with an Alamat
// lacak first (by its name), then the couriers known here ("JNE REG" is JNE). Not to be confused with ad tracking.

/** `direct`: the address holds the number. Otherwise it is the courier's page, where the buyer types it. */
export type TrackingLink = { url: string; direct: boolean }
export type OwnTracking = { name: string; url: string }

export const TRACKING_URL_MAX = 300
const CODE = /\{\{\s*tracking_code\s*\}\}/gi

/**
 * The couriers' own sites, each opened on 2026-12-27 with a made-up number: `link` when the site read the number from
 * the address, else only `page` (JNE, SiCepat, and Wahana take it in a form, behind a captcha or not at all from a link).
 */
export const KNOWN_COURIERS: { name: string; match: RegExp; page?: string; link?: (code: string) => string }[] = [
  { name: 'JNE', match: /^jne\b/, page: 'https://www.jne.co.id/tracking-package' },
  // J&T Cargo is another company, with another site.
  { name: 'J&T', match: /^(j ?& ?t|jnt)\b(?!.*\bcargo\b)/, link: (code) => `https://www.jet.co.id/track?bills=${code}` },
  { name: 'SiCepat', match: /^si ?cepat\b/, page: 'https://www.sicepat.com/checkAwb' },
  { name: 'AnterAja', match: /^anter ?aja\b/, link: (code) => `https://anteraja.id/id/tracking/${code}` },
  { name: 'Pos Indonesia', match: /^(pt )?pos\b/, link: (code) => `https://www.posindonesia.co.id/id/tracking/${code}` },
  { name: 'TIKI', match: /^tiki\b/, link: (code) => `https://www.tiki.id/id/track/${code}` },
  { name: 'Ninja', match: /^ninja\b/, link: (code) => `https://www.ninjaxpress.co/id-id/tracking?id=${code}` },
  { name: 'Lion Parcel', match: /^lion\b/, link: (code) => `https://lionparcel.com/track/stt?q=${code}` },
  { name: 'SPX', match: /^(spx|shopee e?xpress)\b/, link: (code) => `https://spx.co.id/track?${code}` },
  { name: 'ID Express', match: /^id ?express\b/, link: (code) => `https://idexpress.com/lacak-paket?waybillNo=${code}` },
  { name: 'Wahana', match: /^wahana\b/, page: 'https://www.wahana.com/#lacakkiriman' },
]

const plain = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()

/** The link for one resi. Null without a resi, or for a courier nobody gave an address. */
export function trackingLink(courier: string, resi: string, own: readonly OwnTracking[]): TrackingLink | null {
  const name = plain(courier), code = encodeURIComponent(resi.trim())
  if (!name || !code) return null
  const mine = own.find((o) => o.url && plain(o.name) === name)
  if (mine) {
    const url = mine.url.replace(CODE, () => code)
    return { url, direct: url !== mine.url }
  }
  const known = KNOWN_COURIERS.find((k) => k.match.test(name))
  if (!known) return null
  return known.link ? { url: known.link(code), direct: true } : { url: known.page!, direct: false }
}

/** Checks the courier form's Alamat lacak; '' when the courier has none. */
export function parseTrackingUrl(value: unknown): { value: string } | { error: string } {
  const url = value === undefined || value === null ? '' : typeof value === 'string' ? value.trim() : null
  if (url === '') return { value: '' }
  if (url && url.length > TRACKING_URL_MAX) return { error: `Alamat lacak paling banyak ${TRACKING_URL_MAX} karakter.` }
  if (!url || !/^https:\/\/[^/?#]/i.test(url) || !URL.canParse(url.replace(CODE, 'x'))) return { error: 'Alamat lacak harus diawali https://.' }
  return { value: url }
}
