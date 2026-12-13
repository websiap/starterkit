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
