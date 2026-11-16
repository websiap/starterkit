/** @jsxImportSource react */
// Shown on Beranda, in the /app bundle too: links to /admin pages are plain links (a full page load into the admin bundle).
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import type { AttentionReason, BridgeOverview as Overview } from '@/features/gb/overview/contract'
import { dateTime, rupiah } from '@/features/gb/merchants/app/format'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { isLiveConnected } from '@/features/gb/live/app/live'

const REASON: Record<AttentionReason, { label: string; variant: 'destructive' | 'outline' }> = {
  session_expired: { label: 'Sesi GoBiz berakhir', variant: 'destructive' },
  poll_error: { label: 'Gagal baca mutasi', variant: 'outline' },
  callbacks_failed: { label: 'Callback gagal', variant: 'destructive' },
}

function Tile({ label, value, note }: { label: string; value: string | number | undefined; note?: string }) {
  return <Card>
    <CardHeader>
      <CardDescription>{label}</CardDescription>
      <CardTitle className="text-3xl tabular-nums">{value ?? <Skeleton className="h-9 w-16" />}</CardTitle>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </CardHeader>
  </Card>
}

/** Admin dashboard section: the bridge, and the merchants that need someone to act. */
export function BridgeOverview() {
  const { data, error } = useQuery<Overview>({ queryKey: ['/api/admin/bridge'], refetchInterval: () => isLiveConnected() ? 120_000 : 30_000 })
  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  return <section className="space-y-4" aria-labelledby="bridge-title">
    <div className="space-y-1"><h2 id="bridge-title" className="text-lg font-semibold tracking-tight">QRIS Bridge</h2><p className="text-sm text-muted-foreground">Semua merchant. Berubah begitu ada kejadian.</p></div>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Tile label="Merchant siap terima bayar" value={data && `${data.merchants.ready} / ${data.merchants.total}`} note={data?.merchants.inactive ? `${data.merchants.inactive} nonaktif` : undefined} />
      <Tile label="Sesi GoBiz aktif" value={data?.sessions.active} note={data?.sessions.expired ? `${data.sessions.expired} berakhir, perlu login ulang` : undefined} />
      <Tile label="Lunas 24 jam terakhir" value={data && rupiah.format(data.last24h.paid_amount)} note={data && `${data.last24h.paid} lunas · ${data.last24h.expired} kedaluwarsa · ${data.last24h.created} dibuat · ${data.pending} menunggu sekarang`} />
      <Tile label="Callback gagal" value={data?.callbacks.failed} note={data?.callbacks.retrying ? `${data.callbacks.retrying} sedang dicoba ulang` : undefined} />
    </div>
    <Card>
      <CardHeader><CardTitle>Perlu perhatian</CardTitle><CardDescription>Selesaikan lewat login ulang di Koneksi GoBiz, atau kirim ulang callback di tab Callback merchant.</CardDescription></CardHeader>
      <CardContent>
        {!data ? <Skeleton className="h-16 w-full" />
          : data.attention.length === 0 ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="size-4 text-primary" />Semua merchant berjalan normal.</p>
          : <ul className="divide-y">
            {data.attention.map((item) => <li key={`${item.merchant_id ?? 'gobiz'}:${item.reason}`} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-3 text-sm first:pt-0 last:pb-0">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{item.merchant_name ?? 'Koneksi GoBiz'} <span className="font-normal text-muted-foreground">· {item.merchant_id ? <span className="font-mono text-xs">{item.merchant_id}</span> : <a className="underline" href="/admin/connection">buka koneksi</a>}</span></p>
                <p className="text-muted-foreground">{item.reason === 'callbacks_failed' ? `${item.detail} pengiriman berhenti setelah semua percobaan ulang.` : item.detail || 'Tanpa pesan.'}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={REASON[item.reason].variant}>{REASON[item.reason].label}</Badge>
                {item.at && <span className="text-xs text-muted-foreground">{dateTime.format(item.at)}</span>}
              </div>
            </li>)}
          </ul>}
      </CardContent>
    </Card>
  </section>
}
