import { LOCALE } from '@/locale'
import { getPublicSettings } from '@/ui/site'

export const orgTimezone = () => getPublicSettings()['alurkerja.timezone'] ?? 'Asia/Jakarta'

/** Day and time in the organization's timezone. */
export const formatMoment = (ms: number) =>
  new Intl.DateTimeFormat(LOCALE, { timeZone: orgTimezone(), day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(ms)
