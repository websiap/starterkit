// A TV picks up a new build by itself (docs/mizwala/PLAN.md, phase 9). After a deploy, a TV that started from its
// cached page keeps running the old bundle. It compares the entry script it runs with the one `/tv` serves now;
// when they differ it reloads, but only online and outside a prayer phase (entry.tsx decides when), and at most
// once per build every 15 minutes, so a slow network that hands back the cached page cannot cause a reload loop.
// In `dev` the entry is not a hashed `/assets/` file, so nothing ever reloads.

const GUARD_KEY = 'mizwala.reloadFor'
const GUARD_MS = 15 * 60_000

/** The hashed entry script of a page's HTML (`/assets/entry-AbC123.js`), or null. */
export function entryOf(html: string): string | null {
  for (const tag of html.match(/<script\b[^>]*>/gi) ?? []) {
    const src = /\bsrc="([^"]+)"/i.exec(tag)?.[1]
    if (/\btype="module"/i.test(tag) && src && /^\/assets\/[\w.-]+\.js$/.test(src)) return src
  }
  return null
}

export const runningEntry = (): string | null => entryOf(document.querySelector('script[type="module"][src^="/assets/"]')?.outerHTML ?? '')

/** A short build tag for the Layar page: the hash part of the entry file name. */
export const buildTag = (entry: string | null) => entry ? /-([\w]{6,})\.js$/.exec(entry)?.[1]?.slice(0, 8) ?? null : null

/** Whether a reload for `entry` is allowed now, given the last one tried. Pure, for tests. */
export function reloadAllowed(last: { entry: string; at: number } | null, entry: string, now: number): boolean {
  return !last || last.entry !== entry || now - last.at > GUARD_MS
}

/** The newer entry `/tv` serves, or null when it is the same, unknown, or the server cannot be reached. */
export async function newerEntry(): Promise<string | null> {
  const running = runningEntry()
  if (!running) return null
  try {
    const response = await fetch('/tv', { cache: 'no-store', credentials: 'same-origin' })
    if (!response.ok || response.redirected) return null
    const served = entryOf(await response.text())
    return served && served !== running ? served : null
  } catch {
    return null
  }
}

/** Reloads to `entry` unless one was tried for it lately. Returns whether it reloads. */
export function reloadFor(entry: string): boolean {
  let last: { entry: string; at: number } | null = null
  try { last = JSON.parse(localStorage.getItem(GUARD_KEY) ?? 'null') } catch { /* unreadable: treat as none */ }
  if (!reloadAllowed(last, entry, Date.now())) return false
  try { localStorage.setItem(GUARD_KEY, JSON.stringify({ entry, at: Date.now() })) } catch { /* storage full: reload anyway */ }
  location.reload()
  return true
}
