// On-demand QCF v2 per-page font loader for browser <canvas> rendering.
// Loads p{page}.woff2 from the configured CDN/mirror and registers `qcf2-p{page}` in document.fonts.
// A verse is drawn with these fonts or not at all: another font does not have the mushaf's glyphs.
import type { VerseData } from '../lib/reference'

/** A page font is 40 to 200 KB; a connection that needs longer than this is as good as none. */
export const FONT_TIMEOUT_MS = 20_000

const loadedPages = new Set<number>()
const inflight = new Map<string, Promise<boolean>>()

function qcfFontFamily(page: number): string {
  return `qcf2-p${page}`
}

/** The canvas font for a word of a page. Throws while that font is not loaded, so no verse is drawn without it. */
export function qcfFont(page: number, size: number): string {
  if (!loadedPages.has(page)) throw new Error(`The mushaf font of page ${page} is not loaded`)
  return `${size}px "${qcfFontFamily(page)}", serif`
}

function pagesOf(verses: readonly VerseData[]): number[] {
  return [...new Set(verses.flatMap((v) => v.w.map((w) => w[1])))]
}

/** Whether every word of these verses can be drawn now. */
export function versesHaveFonts(verses: readonly VerseData[]): boolean {
  return verses.length > 0 && verses.every((v) => v.w.length > 0) && pagesOf(verses).every((p) => loadedPages.has(p))
}

export async function loadQcfPage(baseUrl: string, page: number): Promise<boolean> {
  if (loadedPages.has(page)) return true
  const url = `${baseUrl.replace(/\/+$/, '')}/p${page}.woff2`
  const existing = inflight.get(url)
  if (existing) return existing

  const promise = (async () => {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const loading = new FontFace(qcfFontFamily(page), `url("${url}") format("woff2")`).load().then((face) => {
        document.fonts.add(face)
        loadedPages.add(page)
      })
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), FONT_TIMEOUT_MS)
      })
      await Promise.race([loading, timeout])
      return true
    } catch {
      await forgetCachedFont(url)
      return false
    } finally {
      clearTimeout(timer)
      inflight.delete(url)
    }
  })()

  inflight.set(url, promise)
  return promise
}

/** True when all fonts of the verses are loaded; false as soon as one of them fails. Calling it again tries again. */
export async function loadVerseFonts(baseUrl: string, verses: readonly VerseData[]): Promise<boolean> {
  try {
    await Promise.all(pagesOf(verses).map(async (page) => {
      if (!(await loadQcfPage(baseUrl, page))) throw new Error(`page ${page}`)
    }))
    return versesHaveFonts(verses)
  } catch {
    return false
  }
}

/** The service worker keeps fonts for good, also a broken answer (a login page of a Wi-Fi): a retry must not get it. */
async function forgetCachedFont(url: string): Promise<void> {
  try {
    for (const name of await caches.keys()) await (await caches.open(name)).delete(url)
  } catch { /* no Cache API here */ }
}
