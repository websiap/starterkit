// Numbers from forms. Browser-safe.

/** A whole number of rupiah or a count; '' and null are null; anything else is NaN. */
export const whole = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'string' && /^\d{1,12}$/.test(v.trim()) ? Number(v.trim()) : v
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : NaN
}
