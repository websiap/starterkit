// The school's dates (setting `schoolpay.timezone`). Pure; used by the server and the browser.

/** Today's date `YYYY-MM-DD` in `timeZone`. */
export function localDate(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const pick = (type: string) => parts.find(part => part.type === type)!.value
  return `${pick('year')}-${pick('month')}-${pick('day')}`
}

/** The start year of the school year of a date: from July, the same year; before, the year before. */
export const schoolYearStart = (date: string) => Number(date.slice(5, 7)) >= 7 ? Number(date.slice(0, 4)) : Number(date.slice(0, 4)) - 1
