/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { rupiah, type Pack, type RefillOffer, type RefillResult } from '../contract'
import { fullDate } from './labels'
import { PaySheet } from './PaySheet'

// Session packages on the pages (SPEC 6.15): what is left or owed, and `Isi ulang paket`.

export const packText = (pack: Pack) => pack.debt ? `Hutang ${pack.debt} sesi` : pack.left ? `Sisa ${pack.left} sesi` : 'Sesi habis'
export const packUntil = (pack: Pack) => pack.left && pack.until ? `berlaku sampai ${fullDate(pack.until)}` : ''
export const refillLabel = (pack: Pack) => pack.unpaid ? 'Bayar paket' : 'Isi ulang paket'

export const PackBadge = ({ pack }: { pack: Pack }) => pack.debt ? <Badge variant="destructive">{packText(pack)}</Badge>
  : pack.left > 2 ? <Badge variant="secondary">{packText(pack)}</Badge> : <Badge variant="outline" className="border-warning/50 text-warning">{packText(pack)}</Badge>

const Row = ({ label, value, className }: { label: string; value: string; className?: string }) => <div className={cn('flex justify-between gap-4', className)}><span>{label}</span><span className="whitespace-nowrap tabular-nums">{value}</span></div>

/** Orders the next package and goes on to its payment; one that is ordered and not paid goes there at once. */
export function Refill({ enrollmentId, onClose }: { enrollmentId: number; onClose: () => void }) {
  const query = useQuery<RefillOffer>({ queryKey: [`/api/bimbel/enrollments/${enrollmentId}/refill`], gcTime: 0, retry: false })
  /** Kept, because ordering and paying change the offer behind the pay sheet. */
  const [bill, setBill] = useState<{ invoiceId: number; offer: RefillOffer } | null>(null)
  const offer = query.data
  if (!bill && offer && offer.unpaid !== null) setBill({ invoiceId: offer.unpaid, offer })
  if (bill) return <PaySheet studentId={bill.offer.studentId} studentName={bill.offer.studentName} parentName={bill.offer.parentName} invoiceId={bill.invoiceId} onClose={onClose} />
  const pays = offer ? Math.min(offer.sessions, offer.debt) : 0, still = offer ? offer.debt - pays : 0
  return (
    <FormDialog title="Isi ulang paket" description={offer ? `${offer.studentName}, ${offer.programName}` : 'Memuat paketnya…'} submit="Buat tagihan paket" busyLabel="Membuat…" canSubmit={!!offer} onClose={onClose}
      onSubmit={async () => {
        const made = await request<RefillResult>(`/api/bimbel/enrollments/${enrollmentId}/refill`, 'POST', { number: offer!.number })
        if (!made.owed) { toast.success(offer!.amount ? 'Paket langsung dibayar dari saldo.' : 'Paket langsung berlaku.'); return onClose() }
        toast.success('Tagihan paket terbit. Lanjutkan dengan pembayarannya.')
        setBill({ invoiceId: made.invoiceId, offer: offer! })
      }}>
      {query.isError ? <p className="text-sm text-destructive" role="alert">{query.error.message}</p> : !offer ? <Skeleton className="h-32 w-full" /> : <>
        <div className="space-y-1 rounded-lg border p-4 text-sm">
          <Row label={offer.description} value={rupiah(offer.amount)} className="font-medium" />
          {offer.debt ? <Row label="Hutang sekarang" value={`${offer.debt} sesi`} /> : <Row label="Sisa sekarang" value={`${offer.left} sesi`} />}
        </div>
        <div className="space-y-1 rounded-lg bg-muted/60 p-4 text-sm">
          <div className="text-xs text-muted-foreground">Setelah dibayar</div>
          {pays > 0 && <Row label="Melunasi hutang, dari yang paling lama" value={`${pays} sesi`} />}
          {still > 0 ? <Row label="Masih hutang" value={`${still} sesi`} className="font-medium text-destructive" /> : <Row label="Sisa" value={`${offer.left + offer.sessions - pays} sesi`} className="font-medium" />}
        </div>
        <p className="text-xs text-muted-foreground">{still > 0 && 'Hutangnya lebih besar dari isi paket. Sisanya dilunasi paket berikutnya. '}Sesi baru dihitung setelah tagihannya lunas{offer.expiresDays ? `, dan berlaku ${offer.expiresDays} hari sejak itu` : ''}.</p>
      </>}
    </FormDialog>
  )
}
