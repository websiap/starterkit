// Reads a product from the product form's JSON in the Worker: the product rules, the block's show window, and the
// uploaded files, which must be in R2 (their size is read there, never taken from the browser).
import { readWindow } from '@/features/kios/blocks'
import { PRODUCT_LIMITS, PRODUCT_MESSAGES, parseProduct, type ProductInput } from '@/features/kios/product'
import type { Result } from '@/features/kios/contract'

export async function productInput(env: Cloudflare.Env, body: Record<string, unknown> | null): Promise<Result<ProductInput>> {
  const parsed = parseProduct(body)
  if (!parsed.ok) return parsed
  const window = readWindow(body?.showFrom, body?.showUntil)
  if (!window.ok) return window
  const files = await Promise.all(parsed.value.files.map(async (f) => {
    if (f.kind !== 'upload') return f
    const object = await env.FILES.head(f.key)
    return object ? { ...f, size: object.size } : null
  }))
  if (files.some((f) => f === null)) return { ok: false, error: PRODUCT_MESSAGES.fileMissing }
  if (files.some((f) => f!.kind === 'upload' && f!.size > PRODUCT_LIMITS.fileBytes)) return { ok: false, error: PRODUCT_MESSAGES.fileTooLarge }
  return { ok: true, value: { ...parsed.value, ...window.value, files: files as ProductInput['files'] } }
}
