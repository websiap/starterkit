// The appearance and the time zone (docs/cms/SPEC.md §7.3): the fixed fonts and zones, the rules of each field, and the
// colors derived from the accent color. Pure: the settings, the Durable Object, the public layout, and the screens share it.
import { safeUrl } from '@/features/cms/templates/contract'
import type { PublicSettings } from '@/features/settings/contract'

/** Fonts the public site can take. '' keeps the site's own; the stacks are in src/project/theme.css. */
export const FONTS = [
  { value: '', label: 'Bawaan' },
  { value: 'sans', label: 'Bersih' },
  { value: 'serif', label: 'Klasik' },
  { value: 'round', label: 'Ramah' },
  { value: 'mono', label: 'Mesin tik' },
]
export const DEFAULT_ACCENT = '#296c4e'
export const COLORS = [
  { value: '#8a4b2a', label: 'Cokelat' },
  { value: DEFAULT_ACCENT, label: 'Hijau' },
  { value: '#1d4ed8', label: 'Biru' },
  { value: '#b3382b', label: 'Merah' },
  { value: '#6d28d9', label: 'Ungu' },
  { value: '#f2c14e', label: 'Kuning' },
]
export const DEFAULT_FOOTER = 'Sebuah ruang untuk berbagi cerita.'

/** Indonesia's three zones have fixed offsets and no daylight saving. */
export const TIME_ZONES = {
  'Asia/Jakarta': { label: 'WIB (Waktu Indonesia Barat)', offset: 7 },
  'Asia/Makassar': { label: 'WITA (Waktu Indonesia Tengah)', offset: 8 },
  'Asia/Jayapura': { label: 'WIT (Waktu Indonesia Timur)', offset: 9 },
}
export const offsetOf = (zone: unknown) => (TIME_ZONES[zone as keyof typeof TIME_ZONES] ?? TIME_ZONES['Asia/Jakarta']).offset

export const checkColor = (value: string) => value === '' || /^#[0-9a-f]{6}$/.test(value) ? null : 'Pilih warna yang tersedia.'
export const checkWhatsapp = (value: string) => value === '' || /^\d{8,15}$/.test(value) ? null : 'Tulis angka saja, dengan kode negara.'
export const checkEmail = (value: string) => value === '' || /^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/.test(value) ? null : 'Alamat email belum lengkap.'
export const checkSocial = (value: string) => value === '' || (safeUrl(value) && /^https:\/\/\S+$/i.test(value)) ? null : 'Alamat harus diawali https://'

/** The setting that holds each field of the appearance. */
export const LOOK_KEYS = {
  name: 'site.title',
  accent: 'cms.accent',
  font: 'cms.font',
  footerText: 'cms.footerText',
  whatsapp: 'cms.whatsapp',
  email: 'cms.email',
  address: 'cms.address',
  instagram: 'cms.instagram',
  facebook: 'cms.facebook',
  tiktok: 'cms.tiktok',
} as const
export type Look = Record<keyof typeof LOOK_KEYS, string>
export const SOCIALS = [['instagram', 'Instagram'], ['facebook', 'Facebook'], ['tiktok', 'TikTok']] as const

/** The appearance as the public settings hold it. */
export function lookOf(settings: PublicSettings | undefined): Look {
  const values = (settings ?? {}) as Record<string, unknown>
  const look = {} as Look
  for (const [field, key] of Object.entries(LOOK_KEYS) as [keyof Look, string][]) {
    look[field] = typeof values[key] === 'string' ? values[key] as string : field === 'footerText' ? DEFAULT_FOOTER : ''
  }
  return look
}

const channels = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16))
const luminance = (hex: string) => {
  const [r, g, b] = channels(hex).map(value => value / 255).map(value => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
/** The WCAG contrast ratio of two `#rrggbb` colors. */
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light! + 0.05) / (dark! + 0.05)
}
/** Black or white, whichever reads better on the accent color. One of them always reaches 4.5:1. */
export const onColor = (hex: string) => contrast('#000000', hex) > contrast('#ffffff', hex) ? '#000000' : '#ffffff'
/** The accent color for text on the page: darkened until it reads on the page's background. */
export function inkOn(hex: string, background = '#fafbf9'): string {
  let ink = hex
  for (let share = 0.95; contrast(ink, background) < 4.5 && share > 0; share -= 0.05) {
    ink = `#${channels(hex).map(value => Math.round(value * share).toString(16).padStart(2, '0')).join('')}`
  }
  return ink
}
