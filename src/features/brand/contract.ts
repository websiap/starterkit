// Shared by client and server: no React, Hono, or database imports.
import { t } from '@/locale'

/** The two logos an admin may upload. Each is stored as uploaded (PNG, JPG, or WebP); an SVG is turned into a PNG first. */
export const LOGO_KINDS = ['logo', 'logo-dark'] as const
export type LogoKind = (typeof LOGO_KINDS)[number]
export const isLogoKind = (value: unknown): value is LogoKind => (LOGO_KINDS as readonly unknown[]).includes(value)

/** The PNGs made from the icon in the admin's browser, by stored name, with their width and height in pixels. */
export const ICON_FILES = {
  'icon-192': 192,
  'icon-512': 512,
  'icon-maskable': 512,
  'apple-touch-icon': 180,
  'favicon-32': 32,
} as const
export type IconName = keyof typeof ICON_FILES
export const ICON_NAMES = Object.keys(ICON_FILES) as IconName[]

/** Every name a stored file may have. */
export const FILE_NAMES: readonly string[] = [...LOGO_KINDS, ...ICON_NAMES]

/** Largest stored logo, in bytes. */
export const LOGO_MAX_BYTES = 256 * 1024
/** Largest stored icon PNG (each size), in bytes. */
export const ICON_MAX_BYTES = 512 * 1024
/** Height of the PNG an SVG logo becomes. */
export const SVG_LOGO_HEIGHT = 256
/** The smallest icon accepted, in pixels (an SVG has no size and is not checked). */
export const ICON_MIN_SIZE = 512
/** How much of the maskable icon the picture fills: Android crops the rest to a circle or squircle. */
export const MASKABLE_SCALE = 0.8

export type ImageType = 'image/png' | 'image/jpeg' | 'image/webp'

/** The type of a raster image from its first bytes, or null. The upload's own Content-Type is not trusted. */
export function imageType(bytes: Uint8Array): ImageType | null {
  const starts = (offset: number, ...values: number[]) => values.every((value, index) => bytes[offset + index] === value)
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (starts(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'
  return null
}

/** Width and height of a PNG from its IHDR chunk, or null when the bytes are not a PNG. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (imageType(bytes) !== 'image/png' || bytes.length < 24) return null
  if (String.fromCharCode(...bytes.subarray(12, 16)) !== 'IHDR') return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

/** Checks an uploaded logo. Returns its type, or an Indonesian error message. */
export function checkLogo(bytes: Uint8Array): { type: ImageType } | { error: string } {
  if (!bytes.length) return { error: t('Pilih gambar logonya.') }
  if (bytes.length > LOGO_MAX_BYTES) return { error: t('Logo lebih besar dari {size} KB.', { size: LOGO_MAX_BYTES / 1024 }) }
  const type = imageType(bytes)
  return type ? { type } : { error: t('Logo harus berupa gambar PNG, JPG, atau WebP.') }
}

/** Checks one PNG made from the icon. Returns an Indonesian error message, or null when it is fine. */
export function checkIconFile(name: IconName, bytes: Uint8Array): string | null {
  if (!bytes.length) return t('Ikon tidak lengkap. Pilih gambarnya lagi.')
  if (bytes.length > ICON_MAX_BYTES) return t('Ikon lebih besar dari {size} KB.', { size: ICON_MAX_BYTES / 1024 })
  const size = pngSize(bytes)
  if (!size || size.width !== ICON_FILES[name] || size.height !== ICON_FILES[name]) return t('Ikon harus berupa gambar PNG persegi dengan ukuran yang benar.')
  return null
}

/** The options on the page "Logo & aplikasi", as saved. */
export type BrandOptions = { logoDisplay: string; shortName: string; maskableColor: string }
export const OPTION_KEYS = { logoDisplay: 'brand.logoDisplay', shortName: 'brand.shortName', maskableColor: 'brand.maskableColor' } as const
