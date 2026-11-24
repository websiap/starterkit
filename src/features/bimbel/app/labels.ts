import { gradeLabel, type StudentStatus } from '../contract'

export const STATUS_LABEL: Record<StudentStatus, string> = { aktif: 'Aktif', cuti: 'Cuti', keluar: 'Keluar' }
export const STATUS_VARIANT: Record<StudentStatus, 'default' | 'secondary' | 'outline'> = { aktif: 'default', cuti: 'secondary', keluar: 'outline' }

export const GRADE_OPTIONS = Array.from({ length: 13 }, (_, grade) => ({ value: String(grade), label: gradeLabel(grade) }))

/** Shows each notice a write returned (a teacher removed, a tariff missing) as a toast. */
export function notify(notices: string[], toast: { message: (text: string) => unknown }) {
  for (const notice of notices) toast.message(notice)
}
