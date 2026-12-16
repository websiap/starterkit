// The storefront's look (SPEC 6): presets of our own, the theme's allowed values, and the CSS variables and classes a
// theme gives the storefront's <html>. Browser-safe: the server renders with it and /admin/tampilan previews with it.

export const BACKGROUNDS = { polos: 'Warna polos', atas: 'Gradasi ke atas', bawah: 'Gradasi ke bawah', gambar: 'Gambar' } as const
export const BUTTON_STYLES = { isi: 'Isi', garis: 'Garis', tegas: 'Bayangan tegas', halus: 'Bayangan halus' } as const
export const BUTTON_SHAPES = { kotak: 'Kotak', membulat: 'Membulat', pil: 'Pil' } as const
export const FONTS = { sans: 'Sans', serif: 'Serif', mono: 'Mono' } as const

type Colors = { bg: string; bg2: string; text: string; button: string; buttonText: string }
export const PRESETS: Record<string, { label: string; colors: Colors }> = {
  daun: { label: 'Daun', colors: { bg: '#eef5ee', bg2: '#d7eadb', button: '#296c4e', buttonText: '#ffffff', text: '#1f2a24' } },
  senja: { label: 'Senja', colors: { bg: '#fff1e6', bg2: '#ffd2b3', button: '#c2541b', buttonText: '#ffffff', text: '#3a2314' } },
  laut: { label: 'Laut', colors: { bg: '#e8f3fb', bg2: '#c3ddf3', button: '#1b64a3', buttonText: '#ffffff', text: '#122b40' } },
  malam: { label: 'Malam', colors: { bg: '#15181d', bg2: '#242a34', button: '#8ab4f8', buttonText: '#0d1b30', text: '#eef1f6' } },
  kertas: { label: 'Kertas', colors: { bg: '#faf7f0', bg2: '#faf7f0', button: '#222222', buttonText: '#ffffff', text: '#222222' } },
}

export type Theme = Colors & {
  /** A preset's id, or `custom` once a colour differs from it. */
  preset: string
  background: keyof typeof BACKGROUNDS
  /** The background image's R2 key, for `background: 'gambar'`. */
  bgImageKey: string
  buttonStyle: keyof typeof BUTTON_STYLES
  buttonShape: keyof typeof BUTTON_SHAPES
  font: keyof typeof FONTS
}

export const DEFAULT_THEME: Theme = {
  preset: 'daun', ...PRESETS.daun.colors, background: 'bawah', bgImageKey: '', buttonStyle: 'isi', buttonShape: 'membulat', font: 'sans',
}

export const THEME_MESSAGES = {
  color: 'Warna harus berupa kode hex, misalnya #1f2a24.',
  preset: 'Tema tidak dikenal.',
  option: 'Pilihan tampilan tidak dikenal.',
  bgImage: 'Pilih gambar latar.',
} as const

const COLOR_KEYS = ['bg', 'bg2', 'text', 'button', 'buttonText'] as const
const HEX = /^#[0-9a-f]{6}$/
const MEDIA_KEY = /^m-[0-9a-f]{32}\.(webp|jpg|png|gif)$/

/**
 * Reads a theme sent by the editor. Every field is required and checked: colours as `#rrggbb`, options from their
 * lists, the preset by id (or `custom`), and an uploaded image when the background is one.
 */
export function parseTheme(raw: unknown): { ok: true; value: Theme } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  const fail = (error: string) => ({ ok: false, error }) as const
  const colors = {} as Colors
  for (const key of COLOR_KEYS) {
    const value = typeof r[key] === 'string' ? (r[key] as string).trim().toLowerCase() : ''
    if (!HEX.test(value)) return fail(THEME_MESSAGES.color)
    colors[key] = value
  }
  if (typeof r.preset !== 'string' || (r.preset !== 'custom' && !Object.hasOwn(PRESETS, r.preset))) return fail(THEME_MESSAGES.preset)
  const pick = <T extends object>(list: T, value: unknown) => (typeof value === 'string' && Object.hasOwn(list, value) ? value as keyof T : null)
  const background = pick(BACKGROUNDS, r.background), buttonStyle = pick(BUTTON_STYLES, r.buttonStyle)
  const buttonShape = pick(BUTTON_SHAPES, r.buttonShape), font = pick(FONTS, r.font)
  if (!background || !buttonStyle || !buttonShape || !font) return fail(THEME_MESSAGES.option)
  const bgImageKey = typeof r.bgImageKey === 'string' ? r.bgImageKey : ''
  if (bgImageKey && !MEDIA_KEY.test(bgImageKey)) return fail(THEME_MESSAGES.bgImage)
  if (background === 'gambar' && !bgImageKey) return fail(THEME_MESSAGES.bgImage)
  return { ok: true, value: { preset: r.preset, ...colors, background, bgImageKey, buttonStyle, buttonShape, font } }
}

/** A stored theme, with defaults for whatever is missing or no longer valid (stored data is never refused). */
export function storedTheme(raw: unknown): Theme {
  const merged = { ...DEFAULT_THEME, ...(raw && typeof raw === 'object' ? raw : {}) }
  const read = parseTheme(merged)
  return read.ok ? read.value : DEFAULT_THEME
}

const RADIUS = { kotak: '4px', membulat: '14px', pil: '999px' } as const
const FONT_STACKS = {
  sans: "'Kios Sans', system-ui, -apple-system, 'Segoe UI', sans-serif",
  serif: "'Kios Serif', Georgia, 'Times New Roman', serif",
  mono: "'Kios Mono', ui-monospace, Menlo, Consolas, monospace",
} as const

/** The CSS variables of a theme, for the storefront's <html> (site/store.css reads them). */
export function themeVars(theme: Theme): Record<string, string> {
  const image = theme.background === 'gambar' && theme.bgImageKey ? `url("/media/${theme.bgImageKey}")` : 'none'
  return {
    '--k-bg': theme.bg, '--k-bg2': theme.background === 'polos' ? theme.bg : theme.bg2, '--k-text': theme.text,
    '--k-button': theme.button, '--k-button-text': theme.buttonText, '--k-radius': RADIUS[theme.buttonShape],
    '--k-font': FONT_STACKS[theme.font], '--k-bg-angle': theme.background === 'atas' ? '0deg' : '180deg', '--k-bg-image': image,
  }
}

/** The classes of a theme, for the storefront's <html>: the button style. */
export const themeClass = (theme: Theme) => `k-btn-${theme.buttonStyle}`

/** `themeVars` as a style attribute. */
export const themeStyle = (theme: Theme) => Object.entries(themeVars(theme)).map(([k, v]) => `${k}:${v}`).join(';')

/** The avatar's letters when there is no photo: the first letters of the first two words of the name. */
export const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase()
