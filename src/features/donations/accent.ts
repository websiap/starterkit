/**
 * The public site's accent colour from the `donations.themeColor` setting: a `#rrggbb` an admin typed, or one of the
 * names the setting used to offer. The result is three CSS custom properties the public stylesheet reads, built only
 * from a value that matched the hex pattern, so a setting can never carry CSS into a page.
 *
 * - `--accent`: the colour as typed, for fills, borders and tints;
 * - `--accent-ink`: text on an accent fill, white unless white would be hard to read (WCAG AA, 4.5:1), then near-black;
 * - `--accent-text`: accent-coloured text on the white page, darkened step by step until it reaches 4.5:1.
 */
export const DEFAULT_ACCENT = '#296c4e'

const NAMED: Record<string, string> = { green: '#296c4e', blue: '#2563a8', teal: '#0f766e', amber: '#a16207' }
const HEX = /^#[0-9a-f]{6}$/
const INK_DARK = '#1a1f1c'

export type Accent = { accent: string; ink: string; text: string }

/** The hex for a stored setting value; anything unrecognised gives the default green. */
export function accentHex(value: unknown): string {
  const raw = String(value ?? '').trim().toLowerCase()
  if (NAMED[raw]) return NAMED[raw]
  return HEX.test(raw) ? raw : DEFAULT_ACCENT
}

const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const toHex = (rgb: number[]) => '#' + rgb.map(c => Math.round(c).toString(16).padStart(2, '0')).join('')

function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map(c => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** Contrast of a colour against white (1 to 21). */
export const contrastOnWhite = (hex: string) => 1.05 / (luminance(channels(hex)) + 0.05)

export function accentFor(value: unknown): Accent {
  const accent = accentHex(value)
  const ink = contrastOnWhite(accent) >= 4.5 ? '#ffffff' : INK_DARK
  let rgb = channels(accent)
  for (let i = 0; i < 20 && contrastOnWhite(toHex(rgb)) < 4.5; i++) rgb = rgb.map(c => c * 0.9)
  return { accent, ink, text: toHex(rgb) }
}

/** The inline style of the public shell. */
export const accentStyle = ({ accent, ink, text }: Accent) => `--accent:${accent};--accent-ink:${ink};--accent-text:${text}`
