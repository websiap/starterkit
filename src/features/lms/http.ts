// Helpers shared by the lms routes (Worker side): ids from the path and the plugin's error answers.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { LMS_LIMITS } from './contract'

/** A positive integer path parameter, or null. */
export function idParam(c: Context<Env>, name = 'id'): number | null {
  const value = c.req.param(name)
  return value && /^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null
}

export const body = jsonInput
export const invalidId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)
export const missing = (c: Context<Env>, what: 'Kursus' | 'Topik' | 'Pelajaran') => c.json({ error: `${what} tidak ditemukan.` }, 404)
export const slugTaken = (c: Context<Env>, what: 'kursus' | 'pelajaran') => c.json({ error: `Slug sudah dipakai ${what} lain.` }, 409)

export const notEnrolled = (c: Context<Env>) => c.json({ error: 'Ikuti kursus ini terlebih dahulu.' }, 403)

export const MESSAGES = {
  course: `Isi judul (maks. ${LMS_LIMITS.title} karakter), slug (huruf kecil, angka, dan tanda hubung), status draf atau terbit, dan gambar berupa URL https.`,
  topic: `Isi judul topik (maks. ${LMS_LIMITS.title} karakter).`,
  lesson: `Isi judul pelajaran (maks. ${LMS_LIMITS.title} karakter); slug hanya huruf kecil, angka, dan tanda hubung; URL video https; durasi dalam detik.`,
  order: 'Urutan kurikulum tidak valid.',
  durations: `Daftar durasi tidak valid (maks. ${LMS_LIMITS.importLessons} pelajaran, durasi dalam detik).`,
  note: `Catatan maksimal ${LMS_LIMITS.note.toLocaleString('id-ID')} karakter.`,
  import: `Data impor tidak valid (maks. ${LMS_LIMITS.importLessons} pelajaran sekali impor).`,
} as const
