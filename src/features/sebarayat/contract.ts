import { ayahCountOf, MAX_IMAGE_VERSES } from './lib/reference'

export const CURATED_THEMES = [
  'doa',
  'sabar',
  'harapan',
  'syukur',
  'tawakal',
  'akhlak',
  'ibadah',
] as const

export type CuratedTheme = (typeof CURATED_THEMES)[number]

export const CURATED_THEME_LABELS: Record<CuratedTheme, { id: string; en: string }> = {
  doa: { id: 'Doa', en: 'Prayers' },
  sabar: { id: 'Sabar & ujian', en: 'Patience & trials' },
  harapan: { id: 'Harapan & ampunan', en: 'Hope & forgiveness' },
  syukur: { id: 'Syukur & dzikir', en: 'Gratitude & remembrance' },
  tawakal: { id: 'Tawakal', en: 'Trust in Allah' },
  akhlak: { id: 'Akhlak & keluarga', en: 'Character & family' },
  ibadah: { id: 'Ibadah & akhirat', en: 'Worship & hereafter' },
}

export type CuratedVerse = {
  id: string
  surah: number
  fromAyah: number
  toAyah: number
  theme: CuratedTheme
  title: string
  sortOrder: number
  active: boolean
}

export type CuratedInput = {
  surah: number
  fromAyah: number
  toAyah: number
  theme: CuratedTheme
  title: string
  sortOrder: number
  active: boolean
}

export type Reciter = {
  id: string
  slug: string
  name: string
  audioBaseUrl: string
  quranComId: number | null
  sortOrder: number
  active: boolean
}

export type ReciterInput = {
  slug: string
  name: string
  audioBaseUrl: string
  quranComId: number | null
  sortOrder: number
  active: boolean
}

export const HIT_KINDS = ['page', 'image_export', 'video_export'] as const
export type HitKind = (typeof HIT_KINDS)[number]

export type SebarAyatSummary = {
  curatedCount: number
  reciterCount: number
  imageExports: number
  videoExports: number
}

export function isHitKind(value: string): value is HitKind {
  return (HIT_KINDS as readonly string[]).includes(value)
}

export function isCuratedTheme(value: string): value is CuratedTheme {
  return (CURATED_THEMES as readonly string[]).includes(value)
}

export function parseCuratedInput(raw: unknown): CuratedInput | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const surah = Math.trunc(Number(o.surah))
  const fromAyah = Math.trunc(Number(o.fromAyah))
  const toAyah = Math.trunc(Number(o.toAyah ?? o.fromAyah))
  const theme = typeof o.theme === 'string' ? o.theme : ''
  const title = typeof o.title === 'string' ? o.title.trim() : ''
  const sortOrder = Number.isFinite(Number(o.sortOrder)) ? Math.trunc(Number(o.sortOrder)) : 0
  const active = o.active === undefined ? true : Boolean(o.active)

  if (!Number.isFinite(surah) || surah < 1 || surah > 114) return null
  const max = ayahCountOf(surah)
  if (!Number.isFinite(fromAyah) || fromAyah < 1 || fromAyah > max) return null
  if (!Number.isFinite(toAyah) || toAyah < fromAyah || toAyah > max) return null
  if (toAyah - fromAyah + 1 > MAX_IMAGE_VERSES) return null
  if (!isCuratedTheme(theme)) return null
  if (title.length < 1 || title.length > 160) return null

  return { surah, fromAyah, toAyah, theme, title, sortOrder, active }
}

export function parseReciterInput(raw: unknown): ReciterInput | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const slug = typeof o.slug === 'string' ? o.slug.trim().toLowerCase() : ''
  const name = typeof o.name === 'string' ? o.name.trim() : ''
  const audioBaseUrl = typeof o.audioBaseUrl === 'string' ? o.audioBaseUrl.trim().replace(/\/+$/, '') : ''
  const quranComId =
    o.quranComId === null || o.quranComId === undefined || o.quranComId === ''
      ? null
      : Math.trunc(Number(o.quranComId))
  const sortOrder = Number.isFinite(Number(o.sortOrder)) ? Math.trunc(Number(o.sortOrder)) : 0
  const active = o.active === undefined ? true : Boolean(o.active)

  if (!/^[a-z0-9][a-z0-9-]{1,48}$/.test(slug)) return null
  if (name.length < 1 || name.length > 120) return null
  if (!/^https?:\/\/.+/.test(audioBaseUrl) || audioBaseUrl.length > 300) return null
  if (quranComId !== null && (!Number.isFinite(quranComId) || quranComId < 1 || quranComId > 999)) return null

  return { slug, name, audioBaseUrl, quranComId, sortOrder, active }
}
