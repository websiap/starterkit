// `blog.mediaImport` (SPEC §5 "URL import"): the Worker fetches an image for an agent. `https` at every step, at most
// 3 redirects, 10 seconds in all, at most 5 MB (the download stops past it); the bytes then follow §1 Media.
import { MEDIA_MAX_BYTES, SIZE_ERROR, type MediaItem } from './contract'
import { readCapped, storeImage } from './http'

export const IMPORT_REDIRECTS = 3
export const IMPORT_TIMEOUT_MS = 10_000

type Fetcher = (url: string, init: RequestInit) => Promise<Response>

const httpsUrl = (value: string): URL | null => {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url : null
  } catch {
    return null
  }
}

/** The file name the URL's last path segment suggests. */
const nameOf = (url: URL) => decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? '').slice(0, 200) || 'gambar'

export async function importImage(env: Cloudflare.Env, source: string, alt: string, userId: number, fetcher: Fetcher = fetch): Promise<{ item: MediaItem } | { error: string }> {
  const downloaded = await download(source, fetcher)
  if ('error' in downloaded) return downloaded
  const stored = await storeImage(env, downloaded.bytes, downloaded.name, alt, userId)
  return 'error' in stored ? { error: stored.error } : stored
}

async function download(source: string, fetcher: Fetcher): Promise<{ bytes: Uint8Array; name: string } | { error: string }> {
  let url = httpsUrl(source)
  if (!url) return { error: 'Alamat gambar harus diawali https://.' }
  const signal = AbortSignal.timeout(IMPORT_TIMEOUT_MS)
  try {
    for (let redirects = 0; ; redirects++) {
      const response = await fetcher(url.href, { redirect: 'manual', signal, headers: { Accept: 'image/*' } })
      if (response.status >= 300 && response.status < 400 && response.headers.has('Location')) {
        await response.body?.cancel()
        if (redirects === IMPORT_REDIRECTS) return { error: `Terlalu banyak pengalihan (lebih dari ${IMPORT_REDIRECTS}).` }
        const next = httpsUrl(new URL(response.headers.get('Location')!, url).href)
        if (!next) return { error: 'Pengalihan ke alamat yang bukan https ditolak.' }
        url = next
        continue
      }
      if (!response.ok) { await response.body?.cancel(); return { error: `Server gambar menjawab ${response.status}.` } }
      if (Number(response.headers.get('Content-Length') ?? 'NaN') > MEDIA_MAX_BYTES) { await response.body?.cancel(); return { error: SIZE_ERROR } }
      const bytes = await readCapped(response.body)
      return bytes ? { bytes, name: nameOf(url) } : { error: SIZE_ERROR }
    }
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) return { error: `Unduhan melewati ${IMPORT_TIMEOUT_MS / 1000} detik.` }
    return { error: 'Gambar tidak bisa diunduh dari alamat itu.' }
  }
}
