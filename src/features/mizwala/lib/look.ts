// The looks a TV can have (docs/mizwala/SPEC.md, "Display templates"): four templates and eight palettes. Pure: shared
// by the settings, the server, the admin pages, and the TV.

export const TEMPLATES = [
  { value: 'mozaik', label: 'Mozaik', description: 'Kotak-kotak modern. Untuk masjid yang punya banyak informasi.' },
  { value: 'panggung', label: 'Panggung', description: 'Gambar memenuhi layar, jadwal di panel bawah. Untuk masjid yang sering memasang poster.' },
  { value: 'fokus', label: 'Fokus', description: 'Minimalis: jam dan hitung mundur raksasa, tanpa slide. Untuk ruang besar.' },
  { value: 'klasik', label: 'Klasik', description: 'Daftar jadwal di samping, slide di sebelahnya.' },
] as const
export type Template = (typeof TEMPLATES)[number]['value']

/** `perPrayer`: every prayer has its own colour, and the screen follows the prayer under way or coming next. */
export const PALETTES = [
  { value: 'zaitun', label: 'Zaitun', perPrayer: false },
  { value: 'malam', label: 'Biru malam', perPrayer: false },
  { value: 'pasir', label: 'Terang', perPrayer: false },
  { value: 'kontras', label: 'Kontras tinggi', perPrayer: false },
  { value: 'monokrom', label: 'Monokrom', perPrayer: false },
  { value: 'pelangi', label: 'Pelangi (gelap)', perPrayer: true },
  { value: 'ceria', label: 'Ceria (terang)', perPrayer: true },
  { value: 'langit', label: 'Langit (berganti tiap waktu)', perPrayer: true },
] as const
export type Palette = (typeof PALETTES)[number]['value']

export const DEFAULT_TEMPLATE: Template = 'mozaik'
export const DEFAULT_PALETTE: Palette = 'pelangi'

export const isTemplate = (value: unknown): value is Template => TEMPLATES.some(item => item.value === value)
export const isPalette = (value: unknown): value is Palette => PALETTES.some(item => item.value === value)
/** Palettes with a light background, which take the logo made for light. */
export const isLight = (palette: Palette) => palette === 'pasir' || palette === 'ceria'

/** One TV's own look; null follows the general setting. */
export type Look = { template: Template | null; palette: Palette | null }

/** `{ template, palette }` from the Layar page, each a known value or null; else why it is refused. */
export function parseLook(value: unknown): Look | { error: string } {
  const { template = null, palette = null } = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  if (template !== null && !isTemplate(template)) return { error: 'Template tidak dikenal.' }
  if (palette !== null && !isPalette(palette)) return { error: 'Warna tidak dikenal.' }
  return { template, palette }
}
