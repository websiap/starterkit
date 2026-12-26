// Meta Pixel and GA4 in the browser (SPEC 20), on the pages that may run them. Nothing is requested from Meta or Google
// before the visitor's choice (or the store's "Langsung" without a refusal) allows it. The bar, the choice, and what is
// sent: the page, the product's code, title, price, and amount, and an event id; never anything about the buyer.
// The shape follows the donations branch's tracking-tags.ts (commit d3d878b17).
import { CHOICE_KEY, choiceText, mayTrack, PURCHASE_KEY, readChoice, type Choice, type TrackedItem, type TrackedPurchase, type TrackedView, type Tracking } from '../tracking'

type Queue = ((...args: unknown[]) => void) & { queue: unknown[]; callMethod?: (...args: unknown[]) => void; push?: unknown; loaded?: boolean; version?: string }
const w = window as unknown as { fbq?: Queue; _fbq?: Queue; dataLayer?: unknown[] }
const config = JSON.parse(document.getElementById('k-tracking')!.textContent!) as Tracking & { view: TrackedView | null }

const choice = (): Choice | null => { try { return readChoice(localStorage.getItem(CHOICE_KEY), Date.now()) } catch { return null } }

function load(src: string) {
  const el = document.createElement('script')
  el.async = true
  el.src = src
  document.head.appendChild(el)
}

/** Meta's stub: calls wait in the queue until fbevents.js has loaded. */
function pixel(id: string) {
  const fbq: Queue = Object.assign((...args: unknown[]) => { if (fbq.callMethod) fbq.callMethod(...args); else fbq.queue.push(args) }, { queue: [] as unknown[], loaded: true, version: '2.0' })
  fbq.push = fbq
  w.fbq = w._fbq = fbq
  // No automatic button clicks and page data.
  fbq('set', 'autoConfig', false, id)
  fbq('init', id)
  load('https://connect.facebook.net/en_US/fbevents.js')
}
function analytics(id: string) {
  w.dataLayer = []
  gtag('js', new Date())
  gtag('config', id, { allow_google_signals: false, allow_ad_personalization_signals: false })
  load(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`)
}
// gtag.js reads the `arguments` object itself, not an array.
function gtag(..._: unknown[]) { w.dataLayer!.push(arguments) }

const EVENTS = { product: ['ViewContent', 'view_item'], checkout: ['InitiateCheckout', 'begin_checkout'], purchase: ['Purchase', 'purchase'] } as const
function send(event: keyof typeof EVENTS, id: string, value: number, items: TrackedItem[]) {
  const [meta, google] = EVENTS[event]
  w.fbq?.('track', meta, {
    currency: 'IDR', value, content_type: 'product', content_ids: items.map((i) => i.code), content_name: items.map((i) => i.title).join(', '),
    contents: items.map((i) => ({ id: i.code, quantity: i.quantity, item_price: i.price })),
  }, { eventID: id })
  if (config.google) gtag('event', google, {
    currency: 'IDR', value, event_id: id, ...(event === 'purchase' && { transaction_id: id }),
    items: items.map((i) => ({ item_id: i.code, item_name: i.title, quantity: i.quantity, price: i.price })),
  })
}

let started = false
function start() {
  if (started) return
  started = true
  if (config.google) analytics(config.google) // sends page_view itself
  if (config.meta) { pixel(config.meta); w.fbq!('track', 'PageView') }
  if (config.view) { const { event, item } = config.view; send(event, crypto.randomUUID(), item.price * item.quantity, [item]) }
  if (purchase) { const p = purchase; purchase = null; send('purchase', p.id, p.total, p.items) }
}

/** Removes the tags' cookies, on this host and on every domain above it. */
function forget() {
  const names = document.cookie.split('; ').map((c) => c.split('=')[0]!).filter((n) => /^(_fbp|_fbc|_ga(_.*)?)$/.test(n))
  const labels = location.hostname.split('.')
  for (const name of names) for (const domain of ['', ...labels.map((_, i) => `; domain=.${labels.slice(i).join('.')}`)]) document.cookie = `${name}=; max-age=0; path=/${domain}`
}

function decide(answer: Choice) {
  try { localStorage.setItem(CHOICE_KEY, choiceText(answer, Date.now())) } catch { /* private browsing: asked again next time */ }
  document.getElementById('k-consent-bar')?.remove()
  if (answer === 'yes') start()
  else {
    if (started) {
      // A loaded tag cannot be unloaded, and GA4 sends what it still holds when the page closes. A policy added to the
      // page only ever makes it stricter: from here on the browser refuses every other host, until the reload.
      const policy = document.createElement('meta')
      policy.httpEquiv = 'Content-Security-Policy'
      policy.content = "connect-src 'self'; img-src 'self' data:; script-src 'self'; frame-src 'none'"
      document.head.appendChild(policy)
      location.reload()
    }
    forget()
  }
}

/** The bar with the two equal answers: when the visitor has not chosen, and from "Pengaturan privasi". */
function ask() {
  if (document.getElementById('k-consent-bar')) return
  const names = [config.meta && 'Meta Pixel', config.google && 'Google Analytics'].filter(Boolean).join(' dan ')
  const bar = Object.assign(document.createElement('section'), { id: 'k-consent-bar' })
  bar.setAttribute('aria-label', 'Pengaturan privasi')
  const text = Object.assign(document.createElement('p'), { textContent: `Toko ini ingin memakai ${names} untuk mengukur iklan dan kunjungan.` })
  const row = document.createElement('div')
  for (const [answer, label] of [['yes', 'Izinkan'], ['no', 'Tolak']] as const) {
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label })
    button.addEventListener('click', () => decide(answer))
    row.appendChild(button)
  }
  bar.appendChild(text)
  bar.appendChild(row)
  document.body.appendChild(bar)
}

/** `/terima-kasih`: what the order page left for this page, read once. */
function takePurchase(): TrackedPurchase | null {
  const message = document.getElementById('k-thanks-message')
  if (!message) return null
  try {
    const stored = JSON.parse(sessionStorage.getItem(PURCHASE_KEY) ?? 'null') as TrackedPurchase | null
    sessionStorage.removeItem(PURCHASE_KEY)
    if (!stored) return null
    message.textContent = stored.message
    message.hidden = !stored.message
    // Back through the history: the order's address holds its secret, so it is nowhere on this page.
    const back = document.getElementById('k-thanks-back')!
    back.hidden = false
    back.addEventListener('click', () => history.back())
    return stored
  } catch { return null }
}

let purchase = takePurchase()
// The editor's preview (a frame) neither asks nor tracks.
if (self === top) {
  document.getElementById('k-privacy')!.addEventListener('click', ask)
  const run = () => { const c = choice(); if (mayTrack(c, config.mode)) start(); else if (c === null) ask() }
  const doc = document as Document & { prerendering?: boolean }
  if (doc.prerendering) document.addEventListener('prerenderingchange', run, { once: true }); else run()
}
