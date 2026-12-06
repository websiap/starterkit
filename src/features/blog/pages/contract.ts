// Static pages (docs/blog/SPEC.md §1 "Pages"): flat, at `/<slug>`, with an optional place in the menu. Pure.
import { LIMITS, SLUG, type FieldErrors, type PostState, type PostStatus } from '@/features/blog/contract'

export type Page = {
  id: number
  title: string
  slug: string
  body: string
  status: PostStatus
  state: PostState
  menu_order: number | null
  published_at: string | null
  created_at: string
  updated_at: string
}
export type PageSummary = Omit<Page, 'body'>
export type PageInput = { title: string; slug: string; body: string; menu_order: number | null }
export type MenuItem = { title: string; slug: string }

export const MENU_ORDER_MAX = 999

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

export function parsePageInput(value: unknown): { input: PageInput } | { errors: FieldErrors } {
  if (!isObject(value)) return { errors: { body: 'Kirim data halaman sebagai objek JSON.' } }
  const errors: FieldErrors = {}
  const title = typeof value.title === 'string' ? value.title.trim() : ''
  const slug = value.slug === undefined || value.slug === null ? '' : typeof value.slug === 'string' ? value.slug.trim() : null
  const body = typeof value.body === 'string' ? value.body.replace(/\s+$/, '') : ''
  const order = value.menu_order ?? null
  if (!title) errors.title = 'Judul wajib diisi.'
  else if (title.length > LIMITS.title) errors.title = `Judul paling panjang ${LIMITS.title} karakter.`
  if (slug === null || (slug && (slug.length > LIMITS.slug || !SLUG.test(slug)))) errors.slug = `Slug hanya huruf kecil, angka, dan tanda hubung, paling panjang ${LIMITS.slug} karakter.`
  if (!body.trim()) errors.body = 'Isi halaman wajib diisi.'
  else if (body.length > LIMITS.body) errors.body = `Isi halaman paling panjang ${LIMITS.body.toLocaleString('id-ID')} karakter.`
  if (order !== null && (!Number.isSafeInteger(order) || (order as number) < 0 || (order as number) > MENU_ORDER_MAX)) errors.menu_order = `Urutan menu harus bilangan bulat 0 sampai ${MENU_ORDER_MAX}, atau kosong.`
  if (Object.keys(errors).length) return { errors }
  return { input: { title, slug: slug!, body, menu_order: order as number | null } }
}
