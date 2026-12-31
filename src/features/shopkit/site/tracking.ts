// Facebook Pixel, Tiktok Pixel, and GA4 in the browser, on the pages that may run them (storePage's `tags`). Nothing is
// requested from Meta, TikTok, or Google before the visitor's choice (or the store's "Langsung" without a refusal) allows
// it. On Checkout this script runs twice: beside the form, where it only asks and opens the frame, and in that frame, where
// the tags load. Built on kioslink's site/lacak.ts.
import { AFFILIATE_STORAGE_KEY } from '../affiliate-contract'
import { CHOICE_KEY, choiceText, EVENT_NAMES, mayTrack, PURCHASE_KEY, readChoice, TAG_FRAME, trackingNames, type Choice, type PageTracking, type TrackedEvent, type TrackedPurchase } from '../tracking'
import { LEAVE, TRACK } from './track'

type Queue = ((...args: unknown[]) => void) & { queue: unknown[]; callMethod?: (...args: unknown[]) => void; push?: unknown; loaded?: boolean; version?: string }
type TikTok = unknown[] & Record<string, (...args: unknown[]) => void> & { methods?: string[]; _i?: Record<string, unknown>; _t?: Record<string, number>; _o?: Record<string, object> }
const w = window as unknown as { fbq?: Queue; _fbq?: Queue; dataLayer?: unknown[]; ttq?: TikTok; TiktokAnalyticsObject?: string }
const config = JSON.parse(document.getElementById('shopkit-tracking')!.textContent!) as PageTracking

const choice = (): Choice | null => { try { return readChoice(localStorage.getItem(CHOICE_KEY), Date.now()) } catch { return null } }

function load(src: string) {
  const el = document.createElement('script')
  el.async = true
  el.src = src
  document.head.appendChild(el)
}

/** Meta's stub: calls wait in the queue until fbevents.js has loaded. */
function metaPixel(id: string) {
  const fbq: Queue = Object.assign((...args: unknown[]) => { if (fbq.callMethod) fbq.callMethod(...args); else fbq.queue.push(args) }, { queue: [] as unknown[], loaded: true, version: '2.0' })
  fbq.push = fbq
  w.fbq = w._fbq = fbq
  // No automatic button clicks and page data.
  fbq('set', 'autoConfig', false, id)
  fbq('init', id)
  fbq('track', 'PageView')
  load('https://connect.facebook.net/en_US/fbevents.js')
}

/** TikTok's stub: `ttq` is an array of waiting calls, `[method, ...arguments]`, that events.js takes over. */
function tiktokPixel(id: string) {
  const methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie', 'disableCookie', 'holdConsent', 'revokeConsent', 'grantConsent']
  const queue = () => { const q = [] as unknown as TikTok; for (const m of methods) q[m] = (...args) => { q.push([m, ...args]) }; return q }
  const src = 'https://analytics.tiktok.com/i18n/pixel/events.js', ttq = queue()
  const own = queue()
  Object.assign(own, { _u: src })
  Object.assign(ttq, { methods, _i: { [id]: own }, _t: { [id]: Date.now() }, _o: { [id]: {} }, instance: (key: string) => (ttq._i as Record<string, unknown>)[key] })
  w.TiktokAnalyticsObject = 'ttq'
  w.ttq = ttq
  ttq.page!()
  load(`${src}?sdkid=${encodeURIComponent(id)}&lib=ttq`)
}

function googleAnalytics(id: string) {
  w.dataLayer = []
  gtag('js', new Date())
  gtag('config', id, { allow_google_signals: false, allow_ad_personalization_signals: false }) // sends page_view itself
  load(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`)
}
// gtag.js reads the `arguments` object itself, not an array.
function gtag(..._: unknown[]) { w.dataLayer!.push(arguments) }

/** One moment, in each service's own words. The same event id goes to Meta and TikTok; a purchase has the server's. */
function send(event: TrackedEvent) {
  const names = EVENT_NAMES[event.event], id = event.event === 'purchase' ? event.id : crypto.randomUUID()
  if (event.event === 'search') {
    w.fbq?.('track', names.meta, { search_string: event.search }, { eventID: id })
    w.ttq?.track!(names.tiktok, { search_string: event.search }, { event_id: id })
    if (config.google) gtag('event', names.google, { search_term: event.search })
    return
  }
  const { items, value } = event, content_type = event.group ? 'product_group' : 'product'
  w.fbq?.('track', names.meta, {
    currency: 'IDR', value, content_type, content_ids: items.map((i) => i.id), content_name: items.map((i) => i.name).join(', '),
    contents: items.map((i) => ({ id: i.id, quantity: i.quantity, item_price: i.price })),
  }, { eventID: id })
  w.ttq?.track!(names.tiktok, {
    currency: 'IDR', value, content_type, contents: items.map((i) => ({ content_id: i.id, content_type, content_name: i.name, quantity: i.quantity, price: i.price })),
  }, { event_id: id })
  if (config.google) gtag('event', names.google, {
    currency: 'IDR', value, ...(event.event === 'purchase' && { transaction_id: id }),
    items: items.map((i) => ({ item_id: i.id, item_name: i.name, quantity: i.quantity, price: i.price })),
  })
}

/** What this page is about, sent when tags start: a visitor who agrees later is still looking at it. */
const about: TrackedEvent[] = []
function tell(event: TrackedEvent) {
  if (event.event === 'view' || event.event === 'checkout') about.push(event)
  if (!frame) { if (started) send(event) }
  else if (frameReady) toFrame(event)
  else waiting.push(event)
}
const toFrame = (event: TrackedEvent) => frame!.contentWindow!.postMessage({ [TRACK]: event }, location.origin)

/** Checkout's tags, in a page of their own. The address keeps the campaign, which the tags read. */
let frame: HTMLIFrameElement | null = null, frameReady = false
/** Events for a frame whose script is not there yet. */
let waiting: TrackedEvent[] = []
function openFrame() {
  frame = Object.assign(document.createElement('iframe'), { src: TAG_FRAME + location.search, title: 'Pelacakan', hidden: true, tabIndex: -1 })
  frameReady = false
  waiting = [...about]
  document.body.appendChild(frame)
}

let started = false
function start() {
  if (started) return
  started = true
  if (config.place === 'apart') return openFrame()
  if (config.meta) metaPixel(config.meta)
  if (config.tiktok) tiktokPixel(config.tiktok)
  if (config.google) googleAnalytics(config.google)
  about.forEach(send)
}

/** Removes what the tags stored in this browser: their cookies, on this host and on every domain above it, and TikTok's session. */
function forget() {
  const names = document.cookie.split('; ').map((c) => c.split('=')[0]!).filter((n) => /^(_fbp|_fbc|_ga(_.*)?|_gid|_gcl_.*|_ttp|_tt_.*|ttcsid(_.*)?|ttclid)$/.test(n))
  const labels = location.hostname.split('.')
  for (const name of names) for (const domain of ['', ...labels.map((_, i) => `; domain=.${labels.slice(i).join('.')}`)]) document.cookie = `${name}=; max-age=0; path=/${domain}`
  for (const store of [() => localStorage, () => sessionStorage]) {
    try { const s = store(); for (const key of Object.keys(s)) if (/^(tt_|_tt|ttcsid)/.test(key)) s.removeItem(key) } catch { /* storage closed: nothing kept */ }
  }
  try { localStorage.removeItem(AFFILIATE_STORAGE_KEY) } catch { /* storage closed */ }
}

/** `/terima-kasih`: the order the invoice page left for this page, taken once. Opened again, only the way back stays. */
function takePurchase(): TrackedPurchase | null {
  const back = document.getElementById('shopkit-thanks-back')
  const stored = back && sessionStorage.getItem(PURCHASE_KEY)
  if (!stored) return null
  sessionStorage.setItem(PURCHASE_KEY, 'null')
  // Back through the history: the order's address holds its secret, so it is nowhere on this page.
  back.hidden = false
  back.addEventListener('click', () => history.back())
  return JSON.parse(stored) as TrackedPurchase | null
}

const BAR = 'shopkit-consent'
function decide(answer: Choice) {
  try { localStorage.setItem(CHOICE_KEY, choiceText(answer, Date.now())) } catch { /* private browsing: asked again next time */ }
  document.getElementById(BAR)?.remove()
  if (answer === 'yes') return start()
  // Clear kept affiliate clicks right away (even before the reload branch below).
  try { localStorage.removeItem(AFFILIATE_STORAGE_KEY) } catch { /* storage closed */ }
  if (frame) { // closing it ends the tags; the buyer keeps what they typed
    frame.remove()
    frame = null
    started = false
  } else if (started) {
    // A loaded tag cannot be unloaded, and GA4 sends what it still holds when the page closes. A policy added to the
    // page only ever makes it stricter: from here on the browser refuses every other host, until the reload.
    const policy = document.createElement('meta')
    policy.httpEquiv = 'Content-Security-Policy'
    policy.content = "connect-src 'self'; img-src 'self' data: blob:; script-src 'self'; frame-src 'none'"
    document.head.appendChild(policy)
    location.reload()
  }
  forget()
}

/**
 * The two equal answers, when the visitor has not chosen and from "Pengaturan privasi". A strip above the page's content,
 * not fixed over it: a phone's bottom edge has the buy buttons, and it must not cover those or the checkout's.
 */
function ask() {
  if (document.getElementById(BAR)) return
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => Object.assign(document.createElement(tag), { className, textContent: text })
  const bar = make('section', 'border-b bg-muted/60')
  bar.id = BAR
  bar.tabIndex = -1
  bar.setAttribute('aria-label', 'Pengaturan privasi')
  const inner = make('div', 'mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between')
  const now = choice()
  inner.appendChild(make('p', 'max-w-prose', `Toko ini ingin memakai ${trackingNames(config)} untuk mengukur iklan dan kunjungan. Belanja tetap sama kalau kamu menolak.${now ? ` Pilihanmu sekarang: ${now === 'yes' ? 'Izinkan' : 'Tolak'}.` : ''}`))
  const row = make('div', 'grid shrink-0 grid-cols-2 gap-2')
  for (const [answer, label] of [['yes', 'Izinkan'], ['no', 'Tolak']] as const) {
    const button = make('button', 'min-h-10 rounded-md border border-input bg-background px-6 font-medium hover:bg-muted', label)
    button.type = 'button'
    button.value = answer
    row.appendChild(button)
  }
  inner.appendChild(row)
  bar.appendChild(inner)
  const main = document.querySelector('main')!
  main.parentElement!.insertBefore(bar, main)
}

// Any other page shown in a frame (staff's preview) neither asks nor tracks.
if (config.place === 'frame') {
  if (self !== top && mayTrack(choice(), config.mode)) {
    start()
    addEventListener('message', (event) => { if (event.source === parent && event.origin === location.origin && event.data?.[TRACK]) send(event.data[TRACK] as TrackedEvent) })
    parent.postMessage(TRACK, location.origin)
  }
} else if (self === top) {
  // Listening on the window, before any tag does: TikTok's reports every click, the one on "Tolak" too.
  addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(`#${BAR} button`)
    if (!button) return
    event.stopImmediatePropagation()
    decide(button.value as Choice)
  }, true)
  document.getElementById('shopkit-privacy')!.addEventListener('click', () => {
    ask()
    scrollTo({ top: 0 })
    document.getElementById(BAR)!.focus({ preventScroll: true })
  })
  addEventListener(TRACK, (event) => tell((event as CustomEvent<TrackedEvent>).detail))
  addEventListener(LEAVE, (event) => { if (started) event.preventDefault() })
  addEventListener('message', (event) => {
    if (!frame || event.source !== frame.contentWindow || event.data !== TRACK) return
    frameReady = true
    waiting.splice(0).forEach(toFrame)
  })
  const words = location.pathname === '/produk' ? new URLSearchParams(location.search).get('q')?.trim() : ''
  if (words) about.push({ event: 'search', search: words })
  const counted = takePurchase()
  if (counted) about.push({ event: 'purchase', ...counted })
  const run = () => {
    const c = choice()
    if (mayTrack(c, config.mode)) start()
    else if (c === null) ask()
    else forget() // GA4 writes its cookie once more while the page it was refused on closes
  }
  const doc = document as Document & { prerendering?: boolean }
  if (doc.prerendering) document.addEventListener('prerenderingchange', run, { once: true }); else run()
}
