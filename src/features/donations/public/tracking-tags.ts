// The optional third-party tags of the public pages (INVENTORY 14.1–14.3, PLAN phase 8 item 4).
//
// Consent first: while the institution asks for consent, nothing third-party loads until the visitor presses "Setuju";
// a refusal is remembered for the session and nothing is ever loaded. The ids come from the server (the institution's,
// or this campaign's override), so a page cannot invent one.
//
// What a tag learns is limited on purpose: the campaign's title and its slug, the currency and — for the checkout — the
// amount the donor chose. No name, no contact, no prayer, no invoice number, no proof. The conversion itself is sent by
// the server, with the event id this file generates and the checkout carries along, so the two events dedupe.
type TrackingConfig = {
  metaPixelId: string
  tiktokPixelId: string
  gtmId: string
  consentRequired: boolean
  consentText: string
  campaign: { slug: string; title: string; currency: string } | null
}

const configText = document.getElementById('tracking-config')?.textContent ?? ''
let config: TrackingConfig | null = null
try { config = JSON.parse(configText) as TrackingConfig } catch { config = null }

const CONSENT = 'donations:tracking-consent'
const EVENT_ID = 'donations:event-id'

/** The event id for this visit's funnel events. It is also what the checkout sends, so the server's conversion reuses it. */
function eventId(): string {
  const stored = sessionStorage.getItem(EVENT_ID)
  if (stored) return stored
  const made = crypto.randomUUID()
  sessionStorage.setItem(EVENT_ID, made)
  return made
}

/** Injects one script and resolves when it has loaded (or immediately, when it was already there). */
function script(src: string, id?: string): Promise<void> {
  const existing = id ? document.getElementById(id) : null
  if (existing) return Promise.resolve()
  return new Promise(resolve => {
    const element = document.createElement('script')
    element.async = true
    element.src = src
    if (id) element.id = id
    element.addEventListener('load', () => resolve())
    element.addEventListener('error', () => resolve())
    document.head.appendChild(element)
  })
}

/** Loads every tag the page has an id for, and sends the funnel events that need no amount. */
async function load() {
  if (!config) return
  const { metaPixelId, tiktokPixelId, gtmId, campaign } = config
  if (gtmId) {
    window.dataLayer = window.dataLayer ?? []
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' })
    void script(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`, 'gtm-js')
  }
  if (metaPixelId) {
    window.fbq = window.fbq ?? function (...args: unknown[]) {
      (window.fbq!.queue = window.fbq!.queue ?? []).push(args)
    }
    window.fbq('init', metaPixelId)
    window.fbq('track', 'PageView')
    if (campaign) {
      window.fbq('track', 'ViewContent',
        { content_name: campaign.title, content_ids: [campaign.slug], content_type: 'campaign', currency: campaign.currency },
        { eventID: eventId() })
    }
    await script('https://connect.facebook.net/en_US/fbevents.js', 'meta-pixel')
  }
  if (tiktokPixelId) {
    window.ttq = window.ttq ?? { methods: [], load(id: string) { this.methods.push(['load', id]) }, track(...args: unknown[]) { this.methods.push(['track', ...args]) }, page() { this.methods.push(['page']) } }
    window.ttq.load(tiktokPixelId)
    window.ttq.page()
    if (campaign) window.ttq.track('ViewContent', { content_name: campaign.title, content_id: campaign.slug, currency: campaign.currency }, { event_id: eventId() })
    await script(`https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${encodeURIComponent(tiktokPixelId)}&lib=ttq`, 'tiktok-pixel')
  }
  // The donate box, when the page has one: the first interaction is the checkout's start, once per visit.
  const box = document.getElementById('donate-box')
  if (box && campaign) {
    const start = () => {
      if (sessionStorage.getItem('donations:checkout-tracked')) return
      sessionStorage.setItem('donations:checkout-tracked', '1')
      window.fbq?.('track', 'InitiateCheckout', { content_name: campaign!.title, content_ids: [campaign!.slug], currency: campaign!.currency }, { eventID: eventId() })
      window.ttq?.track('InitiateCheckout', { content_name: campaign!.title, content_id: campaign!.slug, currency: campaign!.currency }, { event_id: eventId() })
    }
    box.addEventListener('click', start, { once: true })
    box.addEventListener('change', start, { once: true })
  }
}

/** The consent panel: a small bar at the bottom with the institution's own words and two answers. */
function askConsent(onAccept: () => void) {
  const bar = document.createElement('div')
  bar.className = 'tracking-consent'
  bar.setAttribute('role', 'dialog')
  bar.setAttribute('aria-label', 'Persetujuan cookie analitik')
  const text = document.createElement('p')
  text.textContent = config!.consentText || 'Kami memakai cookie analitik untuk memahami halaman mana yang paling membantu.'
  const actions = document.createElement('div')
  actions.className = 'tracking-consent-actions'
  const accept = document.createElement('button')
  accept.type = 'button'
  accept.className = 'tracking-consent-accept'
  accept.textContent = 'Setuju'
  const refuse = document.createElement('button')
  refuse.type = 'button'
  refuse.className = 'tracking-consent-refuse'
  refuse.textContent = 'Tidak'
  const close = (answer: 'accepted' | 'refused') => {
    sessionStorage.setItem(CONSENT, answer)
    bar.remove()
    if (answer === 'accepted') onAccept()
  }
  accept.addEventListener('click', () => close('accepted'))
  refuse.addEventListener('click', () => close('refused'))
  actions.appendChild(accept)
  actions.appendChild(refuse)
  bar.appendChild(text)
  bar.appendChild(actions)
  document.body.appendChild(bar)
}

if (config && (config.metaPixelId || config.tiktokPixelId || config.gtmId)) {
  const answer = sessionStorage.getItem(CONSENT)
  if (!config.consentRequired) void load()
  else if (answer === 'accepted') void load()
  else if (answer === null) askConsent(() => void load())
}

export {}
