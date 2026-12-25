/** @jsxImportSource react */
// Pieces shared by the two punch screens (Absen and Lembur): the device position, the location line, and the one primary action.
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Loader, MapPin, MessageSquareWarning, RotateCcw, ScanFace, TriangleAlert, type LucideIcon } from 'lucide-react'
import { Button } from '@/ui/components/button'
import type { Blocker, Fix, Nearest } from './punch-state'

/** How often reading the position failed on this page, for a report to the admin. */
export type Tries = { count: number; first: string; last: string }

/** Follows the device position while the page is open, so the button always uses the fix the user can see. `retry` subscribes again. */
export function usePosition(enabled: boolean): Fix & { retry: () => void; tries: Tries | null } {
  const [fix, setFix] = useState<Fix>({ position: null, error: null })
  const [attempt, setAttempt] = useState(0)
  const [tries, setTries] = useState<Tries | null>(null)
  useEffect(() => {
    if (!enabled) return
    if (!navigator.geolocation) { setFix({ position: null, error: 'Peramban ini tidak mendukung lokasi.' }); return }
    setFix((previous) => ({ ...previous, error: null }))
    const id = navigator.geolocation.watchPosition(
      (p) => setFix({ position: { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }, error: null }),
      (e) => {
        const now = new Date().toISOString()
        setTries((previous) => ({ count: (previous?.count ?? 0) + 1, first: previous?.first ?? now, last: now }))
        setFix((previous) => ({ ...previous, error: e.code === e.PERMISSION_DENIED ? 'Akses lokasi ditolak. Izinkan lokasi untuk situs ini di pengaturan peramban, lalu tekan Coba lagi.' : 'Lokasi belum terbaca. Pastikan GPS aktif, lalu tekan Coba lagi.' }))
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20_000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [enabled, attempt])
  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  return { ...fix, retry, tries }
}

/** Where the employee is, relative to the nearest assigned location. Only rendered while a punch is possible. */
export function LocationLine({ nearest }: { nearest: Nearest | null }) {
  if (!nearest) return null
  return <p className="flex items-start gap-2 text-sm" aria-live="polite">
    <MapPin className={`mt-0.5 size-4 shrink-0 ${nearest.inside ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'}`} aria-hidden />
    <span>
      <strong className={nearest.inside ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'}>{nearest.inside ? `Di dalam radius ${nearest.location.name}` : 'Di luar radius'}</strong>
      <span className="text-muted-foreground"> · {Math.round(nearest.distance)} m dari {nearest.location.name} (radius {nearest.location.radius_m} m)</span>
    </span>
  </p>
}

/**
 * The single primary action of a punch screen. While `blocker` is set the button is off and the reason sits right under it,
 * with the way out when there is one (retry the location, register the face, tell the admin that the location does not work).
 */
export function PrimaryAction({ label, icon: Icon, blocker, onClick, onRetry, onReport }: { label: string; icon: LucideIcon; blocker: Blocker | null; onClick: () => void; onRetry: () => void; onReport?: (message: string) => void }) {
  const waiting = blocker?.kind === 'gps-wait'
  return <div className="space-y-3">
    <Button size="lg" className="h-16 w-full rounded-2xl text-lg" disabled={blocker !== null} onClick={onClick} aria-describedby={blocker ? 'punch-blocker' : undefined}>
      {waiting ? <Loader className="size-5 animate-spin" /> : <Icon className="size-5" />}{label}
    </Button>
    {blocker && <div id="punch-blocker" className={`flex items-start gap-2 text-sm ${waiting ? 'text-muted-foreground' : 'text-destructive'}`} role="status" aria-live="polite">
      {!waiting && <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <div className="space-y-2">
        <p>{blocker.message}</p>
        {(blocker.kind === 'gps-error' || blocker.kind === 'gps-weak') && <div className="flex flex-wrap gap-2">
          {blocker.kind === 'gps-error' && <Button variant="outline" size="sm" onClick={onRetry}><RotateCcw />Coba lagi</Button>}
          {onReport && <Button variant="outline" size="sm" onClick={() => onReport(blocker.message)}><MessageSquareWarning />Lapor ke admin</Button>}
        </div>}
        {blocker.kind === 'face' && <Button variant="outline" size="sm" asChild><Link to="/app/face"><ScanFace />Daftarkan wajah</Link></Button>}
      </div>
    </div>}
  </div>
}
