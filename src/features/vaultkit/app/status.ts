import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { APP_NAME } from '@/app.config'
import type { VaultStatus } from '@/features/vaultkit/contract'
import { request } from '@/ui/shared'
import { emergencySheetHtml } from './sheet'

/** The signed-in account's vault as the server knows it (`GET /api/vaultkit/status`), for the vault's pages. */
export function useStatus() {
  const [status, setStatus] = useState<VaultStatus | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setError('')
    try {
      const next = await request<VaultStatus>('/api/vaultkit/status')
      setStatus(next)
      return next
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Gagal memuat brankas.')
      return null
    }
  }, [])
  useEffect(() => { void load() }, [load])
  return { status, error, load }
}

/** The emergency sheet, and whether it was printed from this browser: only a reminder, nothing on the server uses it. */
export function useSheet(email: string) {
  const key = `vaultkit:sheet:${email}`
  const [printed, setPrinted] = useState(() => { try { return localStorage.getItem(key) === '1' } catch { return false } })
  const print = () => {
    const sheet = window.open('', '_blank')
    if (!sheet) { toast.error('Browser memblokir jendela cetak. Izinkan pop-up untuk situs ini, lalu coba lagi.'); return }
    sheet.document.write(emergencySheetHtml(email, window.location.origin, APP_NAME))
    sheet.document.close()
    sheet.print()
    try { localStorage.setItem(key, '1') } catch { /* private mode */ }
    setPrinted(true)
  }
  /** The sheet on paper no longer counts (a new master password). */
  const reset = () => { try { localStorage.removeItem(key) } catch { /* private mode */ } setPrinted(false) }
  return { printed, print, reset }
}
