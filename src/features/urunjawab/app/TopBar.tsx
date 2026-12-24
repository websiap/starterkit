/** @jsxImportSource react */
import { Bell, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useCounts } from './session'

/** The right end of the top bar: the way back to the site, and what waits for the person (the sidebar shows no numbers). */
export function TopBar() {
  const counts = useCounts()
  const waiting = counts?.moderation ? counts.moderation.waiting + counts.moderation.reports : 0
  const pill = 'flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums'
  return <div className="flex items-center gap-2">
    {waiting > 0 && <Link to="/app/moderasi" className={`${pill} bg-warning/15 text-warning`} aria-label={`Antrean & laporan: ${waiting} perlu ditangani`}><ShieldCheck className="size-3.5" aria-hidden="true" />{waiting}</Link>}
    {!!counts?.unread && <Link to="/app" className={`${pill} bg-primary text-primary-foreground`} aria-label={`Notifikasi: ${counts.unread} belum dibaca`}><Bell className="size-3.5" aria-hidden="true" />{counts.unread}</Link>}
    <a href="/" className="rounded-md px-2 py-1 text-sm font-medium whitespace-nowrap hover:bg-accent">Lihat situs</a>
  </div>
}
