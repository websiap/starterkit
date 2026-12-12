// Reads the prayer settings (src/features/mizwala/settings.ts) from a plain key → value map: the TV's embedded public
// settings, or the admin form's values for its preview. Pure; anything missing or malformed falls back to the default.
import { METHODS, type MethodId } from './methods'
import { DEFAULT_OPTIONS, type Obligatory, type Place, type TimesOptions } from './prayer'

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
