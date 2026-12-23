import type { ShareLink } from '@/features/alurkerja/contract-automation'

export function linkState(link: ShareLink): { active: boolean; label: string } {
  if (link.revokedAt !== null) return { active: false, label: 'Dicabut' }
  if (link.expiresAt !== null && link.expiresAt <= Date.now()) return { active: false, label: 'Kedaluwarsa' }
  return { active: true, label: 'Aktif' }
}
