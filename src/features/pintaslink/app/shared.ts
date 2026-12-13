import { toast } from 'sonner'
import type { LinkState } from '@/features/pintaslink/contract'
import { usePublicSettings } from '@/ui/site'

export const API = '/api/pintaslink'
export const STATE_LABELS: Record<LinkState, string> = { active: 'Aktif', archived: 'Arsip', off: 'Nonaktif' }

/** The address short links start with: the setting, or the address the app is open on. */
export function useBase(): string {
  const base = usePublicSettings()['pintaslink.baseUrl']
  return typeof base === 'string' && base ? base : window.location.origin
}
export const withoutScheme = (url: string) => url.replace(/^https?:\/\//, '')

export async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); toast.success('Link disalin.') }
  catch { toast.error('Browser menolak menyalin. Salin alamatnya secara manual.') }
}
