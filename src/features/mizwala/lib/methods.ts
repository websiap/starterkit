// Calculation methods, kept apart from prayer.ts so settings.ts can list them without loading the astronomy code.
export const METHODS = [
  { value: 'kemenag', label: 'KEMENAG RI (Subuh 20°, Isya 18°)' },
  { value: 'muhammadiyah', label: 'Muhammadiyah (Subuh 18°, Isya 18°)' },
  { value: 'mabims', label: 'MABIMS (Subuh 20°, Isya 18°)' },
  { value: 'ummalqura', label: 'Umm al-Qura, Makkah' },
  { value: 'mwl', label: 'Muslim World League' },
  { value: 'isna', label: 'ISNA, Amerika Utara' },
  { value: 'egypt', label: 'Egyptian General Authority' },
  { value: 'karachi', label: 'Universitas Karachi' },
] as const
export type MethodId = (typeof METHODS)[number]['value']
