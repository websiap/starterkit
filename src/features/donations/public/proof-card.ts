// The social-proof card's behaviour (INVENTORY 13.5, PLAN phase 8 item 3). The server decides whether proof is on and
// which real gifts may be shown; this file only schedules them. Rules that matter:
// - nothing is fabricated: every line comes from a paid, non-trashed donation on a published campaign;
// - a visitor who has dismissed the card, or who asked for reduced motion, gets no card at all;
// - the card is `aria-live=polite`, is not focusable, and never sits on top of the donate button's tap target;
// - a closed tab or a hidden page stops the timers, so a background tab does not rotate anything.
type ProofItem = { name: string; amount: string; currency: string; campaign: string; slug: string; paidAt: number }
type ProofConfig = { style: 'toast' | 'card' | 'ticker'; position: string; delay: number; interval: number; text: string; items: ProofItem[] }

const root = document.getElementById('proof')
const configText = document.getElementById('proof-config')?.textContent ?? ''
let config: ProofConfig | null = null
try { config = JSON.parse(configText) as ProofConfig } catch { config = null }

const DISMISSED = 'donations:proof-dismissed'
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** "3 menit lalu" for a confirmed gift, from its own timestamp — never a hard-coded "baru saja". */
function timeAgo(epochMs: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - epochMs) / 1000))
  if (seconds < 60) return 'baru saja'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} menit lalu`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} jam lalu`
  const days = Math.round(hours / 24)
  return days < 30 ? `${days} hari lalu` : 'beberapa waktu lalu'
}

/** The line for one gift: the configured template with {nama}, {nominal} and {kampanye} filled in. */
function line(item: ProofItem, template: string): string {
  const fallback = '{nama} baru saja berdonasi {nominal} untuk {kampanye}'
  return (template || fallback)
    .replaceAll('{nama}', item.name)
    .replaceAll('{nominal}', item.amount)
    .replaceAll('{kampanye}', item.campaign)
}

/** Builds the card for one gift. Text is set with textContent, so a donor's name can never inject markup. */
function render(item: ProofItem): HTMLElement {
  const card = document.createElement('div')
  card.className = `proof-card proof-card--${config!.style}`
  const link = document.createElement('a')
  link.className = 'proof-link'
  link.href = `/k/${encodeURIComponent(item.slug)}`
  link.target = '_top'
  link.rel = 'noopener'
  if (config!.style === 'card') {
    const head = document.createElement('p')
    head.className = 'proof-head'
    head.textContent = 'Donasi terbaru'
    card.appendChild(head)
  }
  const text = document.createElement('p')
  text.className = 'proof-text'
  text.textContent = line(item, config!.text)
  const when = document.createElement('p')
  when.className = 'proof-when'
  when.textContent = `${timeAgo(item.paidAt)} · ${item.campaign}`
  link.appendChild(text)
  link.appendChild(when)
  card.appendChild(link)
  if (config!.style !== 'toast') {
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'proof-close'
    close.setAttribute('aria-label', 'Tutup pemberitahuan donasi')
    close.textContent = '×'
    close.addEventListener('click', () => {
      sessionStorage.setItem(DISMISSED, '1')
      hide(card)
    })
    card.appendChild(close)
  }
  return card
}

function hide(card: HTMLElement) {
  card.classList.remove('is-visible')
  window.setTimeout(() => card.remove(), 300)
}

if (root && config && config.items.length > 0 && !reduceMotion && !sessionStorage.getItem(DISMISSED)) {
  root.hidden = false
  root.dataset.position = config.position
  root.className = `proof proof--${config.style} proof--${config.position}`
  let index = 0
  let timer = 0

  const step = () => {
    const item = config!.items[index % config!.items.length]!
    index += 1
    const card = render(item)
    root.appendChild(card)
    // The next frame, so the entrance transition runs.
    requestAnimationFrame(() => card.classList.add('is-visible'))
    const shown = config!.style === 'ticker' ? Math.max(6, config!.interval) : Math.max(6, Math.min(config!.interval, 12))
    timer = window.setTimeout(() => {
      hide(card)
      timer = window.setTimeout(step, Math.max(1, config!.interval - shown) * 1000)
    }, shown * 1000)
  }

  timer = window.setTimeout(step, Math.max(1, config!.delay) * 1000)
  // A hidden tab or a closed page stops the rotation; it resumes on the next visible start, never in the background.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      window.clearTimeout(timer)
    } else if (!root.querySelector('.proof-card')) {
      timer = window.setTimeout(step, 1000)
    }
  })
  window.addEventListener('pagehide', () => window.clearTimeout(timer))
}
