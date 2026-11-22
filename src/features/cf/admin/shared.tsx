/** @jsxImportSource react */
import { Check, CircleAlert, CircleX, Clock, Minus } from 'lucide-react'
import { PERM_INFO, PERMS, type Account, type Perm } from '@/features/cf/contract'
import { Badge } from '@/ui/components/badge'

const rtf = new Intl.RelativeTimeFormat('id-ID', { numeric: 'auto' })

/** "12 menit lalu", "kemarin", "dalam 5 jam". */
export function relative(iso: string | null | undefined): string {
  if (!iso) return 'belum pernah'
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000
  const abs = Math.abs(seconds)
  if (abs < 45) return seconds < 0 ? 'baru saja' : 'sebentar lagi'
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute')
  if (abs < 86_400) return rtf.format(Math.round(seconds / 3600), 'hour')
  return rtf.format(Math.round(seconds / 86_400), 'day')
}

export function SyncBadge({ account, invalid = false }: { account: Account; invalid?: boolean }) {
  if (invalid) return <Badge variant="destructive"><CircleX />token ditolak</Badge>
  if (account.queued) return <Badge variant="secondary"><Clock />menunggu sinkron</Badge>
  if (account.sync_status === 'never') return <Badge variant="outline">belum disinkronkan</Badge>
  if (account.sync_status === 'error') return <Badge variant="destructive" title={account.sync_error ?? undefined}><CircleX />gagal · {relative(account.synced_at)}</Badge>
  if (account.sync_status === 'partial') return <Badge variant="warning" title={account.sync_error ?? undefined}><CircleAlert />sebagian · {relative(account.synced_at)}</Badge>
  return <Badge variant="success"><Check />{relative(account.synced_at)}</Badge>
}

export function PermBadges({ perms }: { perms: Perm[] }) {
  return <div className="flex flex-wrap gap-1.5">
    {PERMS.map((perm) => {
      const info = PERM_INFO[perm], has = perms.includes(perm)
      return <Badge key={perm} variant={has ? 'success' : 'outline'} className={has ? '' : 'text-muted-foreground line-through decoration-muted-foreground/60'}
        title={`${info.scope} → ${info.label}: ${info.level} · dipakai untuk ${info.usedFor}`}>{has ? <Check /> : <Minus />}{info.label}</Badge>
    })}
  </div>
}
