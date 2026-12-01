// Whether the browser can install the site as an app. Chromium browsers fire `beforeinstallprompt` once they consider
// the site installable (a manifest with icons); iPhone and iPad have no prompt, only "Tambahkan ke Layar Utama".
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let deferred: InstallPrompt | null = null
const listeners = new Set<() => void>()
const notify = () => { for (const listener of listeners) listener() }

let listening = false

/** Starts listening, once, when the SPA starts: before the browser fires the event. */
export function listenForInstall() {
  if (listening) return
  listening = true
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); deferred = event as InstallPrompt; notify() })
  window.addEventListener('appinstalled', () => { deferred = null; notify() })
}

export const subscribeInstall = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export const canPrompt = () => deferred !== null

/** Shows the browser's install dialog. False when there is none to show. */
export async function promptInstall() {
  const event = deferred
  if (!event) return false
  deferred = null
  notify()
  await event.prompt()
  await event.userChoice
  return true
}

/** Opened as an installed app (no browser bar). */
export const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

/** iPhone or iPad (an iPad asks for the desktop site and says "Macintosh", but has touch). */
export const appleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
