// On-demand QCF v2 per-page font loader for browser <canvas> rendering.
// Loads p{page}.woff2 from the configured CDN/mirror and registers `qcf2-p{page}` in document.fonts.

const loadedPages = new Set<number>()
const inflight = new Map<string, Promise<boolean>>()

export function qcfFontFamily(page: number): string {
  return `qcf2-p${page}`
}

export function isQcfPageLoaded(page: number): boolean {
  return loadedPages.has(page)
}

export async function loadQcfPage(baseUrl: string, page: number): Promise<boolean> {
  if (loadedPages.has(page)) return true
  const cleanBase = baseUrl.replace(/\/+$/, '')
  const key = `${cleanBase}#${page}`
  const existing = inflight.get(key)
  if (existing) return existing

  const promise = (async () => {
    try {
      const url = `${cleanBase}/p${page}.woff2`
      const face = new FontFace(qcfFontFamily(page), `url("${url}") format("woff2")`)
      const loaded = await face.load()
      document.fonts.add(loaded)
      loadedPages.add(page)
      return true
    } catch {
      return false
    } finally {
      inflight.delete(key)
    }
  })()

  inflight.set(key, promise)
  return promise
}

export async function loadQcfPages(baseUrl: string, pages: number[]): Promise<Set<number>> {
  const unique = [...new Set(pages.filter((p) => p >= 1 && p <= 604))]
  const results = await Promise.all(unique.map(async (p) => ({ p, ok: await loadQcfPage(baseUrl, p) })))
  return new Set(results.filter((r) => r.ok).map((r) => r.p))
}
