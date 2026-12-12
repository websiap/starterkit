// Running text (docs/mizwala/SPEC.md, "Content"): rows of label and text whose shortcodes the TV fills from its
// snapshot. A row that names a shortcode the TV has no value for is left out, so the screen never shows
// "Imam hari ini: ". Officers, the cash book, and quotes arrive with phase 6; until then their shortcodes have no value.
export const SHORTCODES = ['imam', 'muadzin', 'jumat', 'kas', 'quote'] as const
export type Shortcode = typeof SHORTCODES[number]
export type TickerItem = { label: string; text: string }

/** The rows as shown: shortcodes filled, rows with a missing value or empty text left out. */
export function fillTicker(rows: TickerItem[], values: Partial<Record<Shortcode, string>>): TickerItem[] {
  const shown: TickerItem[] = []
  for (const row of rows) {
    let missing = false
    const text = row.text.replace(/\{(\w+)\}/g, (whole, name: string) => {
      if (!(SHORTCODES as readonly string[]).includes(name)) return whole
      const value = values[name as Shortcode]?.trim()
      if (!value) missing = true
      return value ?? ''
    }).trim()
    if (!missing && text) shown.push({ label: row.label.trim(), text })
  }
  return shown
}
