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
