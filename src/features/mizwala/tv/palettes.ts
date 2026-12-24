// The colours of the eight palettes as CSS variables on `.tv-root` (docs/mizwala/SPEC.md, "Display templates").
// bg, tile, fg, soft (quiet text), line; accent and `on` (text on it); ink (the accent as text); m, mt (Imsak and
// Terbit); sky1, sky2, hill (the drawing shown without slides);
// mark, mon (a small touch of colour and the text on it; without one, the accent). Text on every fill has a contrast of at least 4.5:1.
import type { Palette } from '../lib/look'

type Colours = Record<string, string>
const SINGLE: Partial<Record<Palette, Colours>> = {
  zaitun: { bg: '#0F1A16', tile: '#1B2B25', fg: '#F6F1E6', soft: '#CFC9B8', accent: '#E0B252', on: '#14201C', line: '#33463E', sky1: '#17332B', sky2: '#C98F3C', hill: '#0B1512' },
  malam: { bg: '#0A1120', tile: '#15203A', fg: '#F2F6FC', soft: '#BECADD', accent: '#7CC0FF', on: '#081222', line: '#2B3A59', sky1: '#0E1B3C', sky2: '#4B79B8', hill: '#060B16' },
  pasir: { bg: '#E9E1D1', tile: '#FFFDF8', fg: '#18231E', soft: '#4A554E', accent: '#14613F', on: '#FFFFFF', line: '#D8CFBC', sky1: '#9CC4C4', sky2: '#F6DDAE', hill: '#2C5A48' },
  kontras: { bg: '#000000', tile: '#141414', fg: '#FFFFFF', soft: '#D6D6D6', accent: '#FFD23F', on: '#000000', line: '#3A3A3A', sky1: '#101010', sky2: '#6B5A1C', hill: '#000000' },
  monokrom: { bg: '#0A0A0A', tile: '#181818', fg: '#F5F5F5', soft: '#BDBDBD', accent: '#EDEDED', on: '#0A0A0A', line: '#333333', sky1: '#141414', sky2: '#5A5A5A', hill: '#050505', mark: '#FF7A33', mon: '#0A0A0A' },
}

/**
 * Per prayer (Subuh … Isya): [fill when next, text on it, accent as text, fill when not next, text on it]. The accent
 * (countdown, titles, full-screen phases) takes the colour of the prayer under way, else of the next one.
 */
type PerPrayer = { base: Colours; k: string[][]; sky: string[][]; day?: string[][] }
const MULTI: Partial<Record<Palette, PerPrayer>> = {
  pelangi: { base: { bg: '#10131F', tile: '#1D2236', fg: '#FFFFFF', soft: '#CDD3E6', line: '#363D5C', hill: '#0A0C16', m: '#0D5F57', mt: '#FFFFFF' },
    k: [['#86BDFF', '#0B1020', '#86BDFF', '#1E4FA3', '#FFFFFF'], ['#FFD23F', '#0B1020', '#FFD23F', '#7D5200', '#FFFFFF'], ['#FF9F57', '#0B1020', '#FF9F57', '#9C3D0D', '#FFFFFF'], ['#FF8FB4', '#0B1020', '#FF8FB4', '#A01B50', '#FFFFFF'], ['#C6ABFF', '#0B1020', '#C6ABFF', '#5631A8', '#FFFFFF']],
    sky: [['#142A66', '#6FA0E8'], ['#1B5C8C', '#F0C95A'], ['#6B2E4A', '#F09A4A'], ['#3E1B5C', '#F0719A'], ['#130F38', '#6E4CC4']] },
  ceria: { base: { bg: '#FFF7EA', tile: '#FFFFFF', fg: '#1C1B2E', soft: '#4C4A63', line: '#E4DCCB', hill: '#33305C', m: '#C4EDE5', mt: '#0B4A43' },
    k: [['#1F5FE0', '#FFFFFF', '#1B52C4', '#D3E4FF', '#12357F'], ['#FFC21A', '#1C1B2E', '#7A5000', '#FFEBA8', '#5C3C00'], ['#FF8A3D', '#1C1B2E', '#A33F0C', '#FFD9BD', '#7A2D05'], ['#D32463', '#FFFFFF', '#B81C55', '#FFD0DE', '#861039'], ['#7A3FE0', '#FFFFFF', '#6430C4', '#E4D7FF', '#43208A']],
    sky: [['#7FB0F5', '#FFE1C2'], ['#6CC5EE', '#FFF0B8'], ['#8CC7E0', '#FFBE85'], ['#8B6BC9', '#FF9FA8'], ['#4C3FA0', '#B79CF0']] },
  langit: { base: { fg: '#FFFFFF', soft: '#E3E7F5' },
    k: [['#A9D0FF', '#0A1638', '#A9D0FF'], ['#FFE066', '#0A2A40', '#FFE066'], ['#FFC078', '#3A1500', '#FFC078'], ['#FFB0C4', '#3A0A2A', '#FFB0C4'], ['#CDB8FF', '#140C3C', '#CDB8FF']],
    // The whole screen changes with the prayer: background from, to, tile, line, hill
    day: [['#0A1440', '#2A459C', '#101E55', '#33468A', '#070D2C'], ['#084A73', '#0C5E88', '#08395A', '#2A6B92', '#052A42'], ['#6B2A05', '#8A3D0A', '#4E1F04', '#8F4A1C', '#381503'], ['#3B1150', '#8E2341', '#48133F', '#7C3168', '#26082E'], ['#0A0828', '#3D2390', '#1A1250', '#40328A', '#060418']],
    sky: [['#0A1440', '#6C8BE0'], ['#0F6E9E', '#A8D8E8'], ['#8A3A10', '#FFB45C'], ['#4A1259', '#F0607A'], ['#0A0828', '#5B3CC0']] },
}

const vars = (colours: Colours) => Object.entries(colours).map(([name, value]) => `--${name}:${value}`).join(';')

function perPrayer(id: string, p: PerPrayer) {
  const root = `.tv-root.p-${id}`
  const rules = p.k.map(([fill, on, ink, quiet, quietText], i) => {
    const day = p.day?.[i]
    return `${root}.n${i}{${vars({ accent: fill, on, ink, sky1: p.sky[i][0], sky2: p.sky[i][1], ...(day && { bg: `linear-gradient(160deg,${day[0]},${day[1]})`, tile: day[2], line: day[3], hill: day[4] }) })}}`
      + (quiet ? `${root} .k${i}{background:${quiet};color:${quietText}}${root} .k${i}.on{background:${fill};color:${on}}` : '')
  })
  const tiles = p.day ? '' : `${root} .pr.minor{background:var(--m);color:var(--mt)}${root} .pr[class*=" k"] em,${root} .pr[class*=" k"] small,${root} .pr.minor em{color:inherit}${root} .pr em{font-weight:600}
${root}.t-klasik .list,${root}.t-klasik .pr{margin-bottom:0}${root}.t-klasik .list .pr[class*=" k"]{margin:calc(var(--u)*.2) 0}`
  return `${root}{${vars(p.base)}}${rules.join('')}${tiles}`
}

export const PALETTE_CSS = [
  ...Object.entries(SINGLE).map(([id, colours]) => `.tv-root.p-${id}{${vars({ ...colours, ink: colours.accent })}}`),
  ...Object.entries(MULTI).map(([id, palette]) => perPrayer(id, palette)),
  // A whole screen in Monokrom's white accent would dazzle a dark hall at Subuh: the adzan stays on black.
  '.tv-root.p-monokrom .ph.adzan{background:var(--bg);color:var(--fg)}.tv-root.p-monokrom .ph.adzan em,.tv-root.p-monokrom .ph.adzan .clock{color:var(--mark)}.tv-root.p-monokrom .ph.adzan p{color:var(--soft)}',
].join('\n')

/** The colours an administrator sees beside a palette's name: background, tile, and accent, or one per prayer. */
export const swatches = (id: Palette): string[] => {
  const single = SINGLE[id]
  return single ? [single.bg, single.tile, single.mark ?? single.accent] : MULTI[id]!.k.map(([fill]) => fill)
}
