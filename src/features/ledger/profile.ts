// The business profile printed on documents (name, address, tax number, bank details, logo). Pure, shared by
// browser and server; the reads and writes are in profile-server.ts.
import type { FieldError } from './contract'

export type BusinessProfile = {
  name: string
  address: string
  phone: string
  email: string
  npwp: string
  /** One account per line. */
  bank: string
  footer: string
  /** A `data:image/...;base64,...` URL, or '' when there is no logo. */
  logo: string
}

/** What the logo may be: a small raster image sent as a data URL. SVG is left out, so a logo can never carry script. */
export const LOGO_MAX_LENGTH = 150_000
const LOGO_FORMAT = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/

export type LogoInput = { dataUrl: string | null }

/** `{ dataUrl }`: a PNG, JPEG, or WebP data URL of at most 150.000 characters, or null to remove the logo. */
export function parseLogo(value: unknown): LogoInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { dataUrl } = value as Record<string, unknown>
  if (dataUrl === null) return { dataUrl: null }
  if (typeof dataUrl !== 'string' || !LOGO_FORMAT.test(dataUrl)) return { error: 'Logo harus berupa gambar PNG, JPEG, atau WebP.', field: 'dataUrl' }
  if (dataUrl.length > LOGO_MAX_LENGTH) return { error: 'Logo terlalu besar. Pakai gambar yang lebih kecil (maks. sekitar 100 KB).', field: 'dataUrl' }
  return { dataUrl }
}
