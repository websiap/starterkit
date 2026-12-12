// Reads the prayer settings (src/features/mizwala/settings.ts) from a plain key → value map: the TV's embedded public
// settings, or the admin form's values for its preview. Pure; anything missing or malformed falls back to the default.
import { METHODS, type MethodId } from './methods'
import { DEFAULT_PHASES, type PhaseSettings } from './phases'
import { DEFAULT_OPTIONS, parseHhmm, type Obligatory, type Place, type TimesOptions } from './prayer'
import type { SleepSettings } from './sleep'

export type PrayerConfig = {
  place: Place
  options: TimesOptions
  showImsak: boolean
  showTerbit: boolean
  hijriCorrection: number
  zoneLabel: string
}

const ZONES: Record<number, string> = { 420: 'WIB', 480: 'WITA', 540: 'WIT' }
const CORRECTION_KEYS: Record<Obligatory, string> = {
  subuh: 'mizwala.correctSubuh', dzuhur: 'mizwala.correctDzuhur', ashar: 'mizwala.correctAshar', maghrib: 'mizwala.correctMaghrib', isya: 'mizwala.correctIsya',
}

const num = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback

export function prayerConfig(values: Record<string, unknown> | undefined): PrayerConfig {
  const v = values ?? {}
  const offset = Number(v['mizwala.utcOffset'] ?? 420)
  const utcOffsetMin = ZONES[offset] ? offset : 420
  const method = METHODS.some(m => m.value === v['mizwala.method']) ? v['mizwala.method'] as MethodId : DEFAULT_OPTIONS.method
  const corrections = Object.fromEntries(Object.entries(CORRECTION_KEYS).map(([prayer, key]) => [prayer, num(v[key], 0, -30, 30)])) as Record<Obligatory, number>
  return {
    place: { latitude: num(v['mizwala.latitude'], -6.1754, -90, 90), longitude: num(v['mizwala.longitude'], 106.8272, -180, 180), utcOffsetMin },
    options: { method, ihtiyatMin: num(v['mizwala.ihtiyat'], DEFAULT_OPTIONS.ihtiyatMin, 0, 10), corrections },
    showImsak: v['mizwala.showImsak'] !== false,
    showTerbit: v['mizwala.showTerbit'] !== false,
    hijriCorrection: num(v['mizwala.hijriCorrection'], 0, -2, 2),
    zoneLabel: ZONES[utcOffsetMin],
  }
}

// Display and phase settings (sections `tampilan` and `fase`).

export type Layout = 'sidebar' | 'bottom' | 'portrait'
export type Palette = 'zaitun' | 'malam' | 'pasir'
export type DisplayConfig = {
  layout: Layout
  palette: Palette
  textScale: number
  showLogo: boolean
  tickerSeconds: number // seconds per 100 characters of running text
  phases: PhaseSettings
  sholatScreen: 'clock' | 'black' | 'calm'
  iqomahMessage: string
  beep: boolean
  fridaySlide: boolean
  sleep: SleepSettings
  qurbanContact: string
}

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => allowed.includes(value as T) ? value as T : fallback
const int = (value: unknown, fallback: number, min: number, max: number) => Math.round(num(value, fallback, min, max))
const minutes = (value: unknown, fallback: number) => (typeof value === 'string' ? parseHhmm(value) : null) ?? fallback

export function displayConfig(values: Record<string, unknown> | undefined): DisplayConfig {
  const v = values ?? {}
  const d = DEFAULT_PHASES
  return {
    layout: pick(v['mizwala.layout'], ['sidebar', 'bottom', 'portrait'], 'sidebar'),
    palette: pick(v['mizwala.palette'], ['zaitun', 'malam', 'pasir'], 'zaitun'),
    textScale: int(v['mizwala.textScale'], 100, 80, 140),
    showLogo: v['mizwala.showLogo'] !== false,
    tickerSeconds: { slow: 14, normal: 10, fast: 7 }[pick(v['mizwala.tickerSpeed'], ['slow', 'normal', 'fast'], 'normal')],
    phases: {
      on: v['mizwala.phasesOn'] !== false,
      beforeAdzanMin: int(v['mizwala.beforeAdzanMin'], d.beforeAdzanMin, 0, 30),
      adzanMin: int(v['mizwala.adzanMin'], d.adzanMin, 1, 15),
      iqomahMin: {
        subuh: int(v['mizwala.iqomahSubuh'], d.iqomahMin.subuh, 0, 30), dzuhur: int(v['mizwala.iqomahDzuhur'], d.iqomahMin.dzuhur, 0, 30),
        ashar: int(v['mizwala.iqomahAshar'], d.iqomahMin.ashar, 0, 30), maghrib: int(v['mizwala.iqomahMaghrib'], d.iqomahMin.maghrib, 0, 30),
        isya: int(v['mizwala.iqomahIsya'], d.iqomahMin.isya, 0, 30),
      },
      sholatMin: int(v['mizwala.sholatMin'], d.sholatMin, 1, 30),
      khutbahMin: int(v['mizwala.khutbahMin'], d.khutbahMin, 10, 60),
      syuruqMin: int(v['mizwala.syuruqMin'], d.syuruqMin, 0, 30),
      tarawihMin: int(v['mizwala.tarawihMin'], d.tarawihMin, 0, 180),
    },
    sholatScreen: pick(v['mizwala.sholatScreen'], ['clock', 'black', 'calm'], 'clock'),
    iqomahMessage: typeof v['mizwala.iqomahMessage'] === 'string' ? v['mizwala.iqomahMessage'] : 'Luruskan dan rapatkan shaf',
    beep: v['mizwala.beep'] === true,
    fridaySlide: v['mizwala.fridaySlide'] !== false,
    sleep: {
      on: v['mizwala.sleepOn'] === true,
      fromMin: minutes(v['mizwala.sleepFrom'], 22 * 60),
      untilMin: minutes(v['mizwala.sleepUntil'], 3 * 60),
      wakeMin: int(v['mizwala.sleepWakeMin'], 20, 5, 120),
    },
    qurbanContact: typeof v['mizwala.qurbanContact'] === 'string' ? v['mizwala.qurbanContact'] : '',
  }
}
