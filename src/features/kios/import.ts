// Reads one lynk.id product for the import (SPEC 21), in the Worker: the block, its description through the sanitiser,
// and its image copied to R2. The image's address comes from outside: `https` at every step, few redirects, a time and
// size limit, and never the key. Copied from the blog's media/import.ts.
import { LIMITS } from './contract'
import { breakLines, hasTag, plainText, plainToHtml } from './description'
import { lynkBlock, type LynkAnswer } from './lynk'
import { mapBlock } from './lynk-map'
import { putImage, readCapped } from './media'
import { PRODUCT_LIMITS, type ProductInput } from './product'
import { hasContent, sanitizeHtml } from './sanitize'

const REDIRECTS = 3, TIMEOUT_MS = 10_000

export async function importProduct(env: Cloudflare.Env, key: string, id: string): Promise<LynkAnswer<{ product: ProductInput; notes: string[] }>> {
  const block = await lynkBlock(key, id)
  if (!block.ok) return block
  const mapped = mapBlock(block.value)
  if (!mapped.ok) return { ...mapped, status: 422 }
  const { product, notes, imageUrl } = mapped

  const clean = await sanitizeHtml(hasTag(product.description) ? product.description : breakLines(product.description.trim()))
  let description = hasContent(clean) ? clean : ''
  if (description.length > PRODUCT_LIMITS.description) {
    const text = plainText(description)
    for (let length = text.length; description.length > PRODUCT_LIMITS.description; length = Math.floor(length * 0.9)) description = plainToHtml(text.slice(0, length))
    notes.push('Deskripsi terlalu panjang, jadi yang disalin hanya teksnya, tanpa format dan gambar.')
  }
  const remote = description.match(/<img [^>]*src="https?:/g)?.length ?? 0
  if (remote) notes.push(`${remote} gambar di dalam deskripsi masih dimuat dari server lain. Unggah gambarnya di sini sebelum akun lynk.id ditutup.`)

  let imageKey = ''
  if (imageUrl) {
    const image = await download(imageUrl)
    const stored = 'bytes' in image ? await putImage(env, image.bytes) : null
    if (stored) imageKey = stored
    else notes.push(`Gambar produk tidak disalin: ${'why' in image ? image.why : 'bukan JPG, PNG, WebP, atau GIF'}. Unggah gambarnya di sini.`)
  }
  return { ok: true, value: { product: { ...product, description, imageKey }, notes } }
}

const httpsUrl = (value: string, base?: URL): URL | null => {
  const url = URL.parse(value, base)
  return url?.protocol === 'https:' && !url.username && !url.password ? url : null
}

async function download(source: string): Promise<{ bytes: Uint8Array } | { why: string }> {
  let url = httpsUrl(source)
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  try {
    for (let redirects = 0; ; redirects++) {
      if (!url) return { why: 'alamatnya bukan https' }
      const response = await fetch(url.href, { redirect: 'manual', signal, headers: { Accept: 'image/*' } })
      const location = response.status >= 300 && response.status < 400 ? response.headers.get('Location') : null
      if (location !== null) {
        await response.body?.cancel()
        if (redirects === REDIRECTS) return { why: 'terlalu banyak pengalihan' }
        url = httpsUrl(location, url)
        continue
      }
      if (!response.ok) { await response.body?.cancel(); return { why: 'servernya tidak memberikan gambar' } }
      const bytes = await readCapped(response.body, LIMITS.imageBytes)
      return bytes ? { bytes } : { why: 'lebih besar dari 2 MB' }
    }
  } catch { return { why: 'servernya tidak bisa dihubungi' } }
}
