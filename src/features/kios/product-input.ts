// Reads a product from the product form's JSON in the Worker: the product rules, the block's show window, and the
// uploaded files, which must be in R2 (their size is read there, never taken from the browser).
import { readWindow } from '@/features/kios/blocks'
import { PRODUCT_LIMITS, PRODUCT_MESSAGES, parseProduct, type ProductInput } from '@/features/kios/product'
import type { ProductFile } from '@/features/kios/files'
import type { Result } from '@/features/kios/contract'

export async function productInput(env: Cloudflare.Env, body: Record<string, unknown> | null): Promise<Result<ProductInput>> {
  const parsed = parseProduct(body)
  if (!parsed.ok) return parsed
  const window = readWindow(body?.showFrom, body?.showUntil)
  if (!window.ok) return window
  // The product's files and its add-ons' (SPEC 18), looked up once per upload.
  const sizes = new Map<string, number>()
  const uploads = [parsed.value.files, ...parsed.value.addons.map((a) => a.files)].flat().flatMap((f) => (f.kind === 'upload' ? [f.key] : []))
  await Promise.all([...new Set(uploads)].map(async (key) => { const object = await env.FILES.head(key); if (object) sizes.set(key, object.size) }))
  if (uploads.some((key) => !sizes.has(key))) return { ok: false, error: PRODUCT_MESSAGES.fileMissing }
  if ([...sizes.values()].some((size) => size > PRODUCT_LIMITS.fileBytes)) return { ok: false, error: PRODUCT_MESSAGES.fileTooLarge }
  const sized = (files: ProductFile[]) => files.map((f) => (f.kind === 'upload' ? { ...f, size: sizes.get(f.key)! } : f))
  return { ok: true, value: {
    ...parsed.value, ...window.value, files: sized(parsed.value.files), addons: parsed.value.addons.map((a) => ({ ...a, files: sized(a.files) })),
  } }
}
