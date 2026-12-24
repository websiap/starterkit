/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { rupiah, type DebtInput, type DebtOffer, type Enrollment, type Pack, type RefillOffer, type RefillResult } from '../contract'
import { Field } from './fields'
import { fullDate } from './labels'
import { PaySheet } from './PaySheet'

// Session packages on the pages (SPEC 6.15): what is left or owed, `Isi ulang paket`, and `Selesaikan hutang sesi`.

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

const Figure = ({ label, value, className }: { label: string; value: number; className?: string }) => <div className={className}><div className="text-xs opacity-80">{label}</div><div className="text-2xl font-semibold tabular-nums">{value}</div></div>

/** On `Kartu siswa`: what is left and owed, and each package with its own expiry. `action`: the button beside the figures. */
export function PackBox({ enrollment, action }: { enrollment: Enrollment & { pack: Pack }; action: ReactNode }) {
  const { pack, lots, debtSince } = enrollment
  const notes = [
    pack.unpaid && 'Ada paket yang belum dibayar; sesinya belum dihitung.',
    debtSince && `Hutang sejak ${fullDate(debtSince)}.${enrollment.status === 'aktif' ? ' Paket berikutnya melunasi hutang dulu, dari yang paling lama.' : ''}`,
    pack.until && `Paling cepat habis masa berlakunya ${fullDate(pack.until)}.`,
  ].filter(Boolean)
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-end justify-between gap-3"><div className="flex gap-6"><Figure label="Sisa sesi" value={pack.left} />{pack.debt > 0 && <Figure label="Hutang sesi" value={pack.debt} className="text-destructive" />}</div>{action}</div>
      {notes.length > 0 && <p className="text-xs text-muted-foreground">{notes.join(' ')}</p>}
      {lots.length > 0 && <ul className="max-h-60 divide-y overflow-y-auto border-t text-xs" aria-label="Paket yang sudah dibayar">{lots.map(lot => (
        <li key={lot.id} className="flex justify-between gap-3 py-2 last:pb-0">
          <span className="min-w-0 wrap-anywhere">{lot.description}<span className="block text-muted-foreground">mulai {fullDate(lot.grantedOn)}{lot.expiresOn && `, berlaku sampai ${fullDate(lot.expiresOn)}`}</span></span>
          <span className="shrink-0 text-right tabular-nums">{lot.used} dipakai{lot.cancelled > 0 && <span className="block">{lot.cancelled} dibatalkan</span>}<span className={cn('block', lot.expired && lot.free ? 'text-destructive' : 'text-muted-foreground')}>{lot.expired && lot.free ? `${lot.free} hangus` : `sisa ${lot.free}`}</span></span>
        </li>
      ))}</ul>}
    </div>
  )
}

const Warning = ({ children }: { children: ReactNode }) => <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">{children}</p>

/** Before money is taken off a package: the sessions already used are owed again. */
export const UsedWarning = ({ used, what = 'Paket sesinya' }: { used: number; what?: string }) => used > 0 && <Warning>{what} sudah dipakai {used} sesi. Setelah dibatalkan, sesi itu menjadi hutang sampai paketnya dibayar.</Warning>

type Way = DebtInput['way'] | 'nanti'

/** What to do with the owed sessions of an enrollment that ends or has ended. `later`: it may also wait. */
export function useDebtChoice(enrollmentId: number, enabled: boolean, later: boolean) {
  const query = useQuery<DebtOffer>({ queryKey: [`/api/bimbel/enrollments/${enrollmentId}/debt`], gcTime: 0, enabled, retry: false })
  const [picked, setPicked] = useState<Way | null>(null)
  const offer = query.data
  const open = offer !== undefined && offer.debt > 0 && offer.unpaid === null
  const way = picked ?? (offer?.price === null ? later ? 'nanti' : 'hapus' : 'tagih')
  return {
    offer, error: query.error?.message, loading: enabled && query.isLoading, open,
    /** The body to send, or undefined when there is nothing to settle now. */
    input: (data: FormData): DebtInput | undefined => open && way !== 'nanti' ? { way, debt: offer.debt, reason: String(data.get('debtReason') ?? '') } : undefined,
    form: query.isError ? <p className="text-sm text-destructive" role="alert">{query.error.message}</p> : enabled && !offer ? <Skeleton className="h-32 w-full" />
      : offer && offer.debt > 0 && (offer.unpaid !== null
        ? <Warning>Masih hutang {offer.debt} sesi, dan paket {offer.unpaid} belum dibayar. Paket itu melunasi hutangnya bila dibayar. Kalau tidak jadi, batalkan dulu tagihannya.</Warning>
        : <DebtForm offer={offer} way={way} later={later} onPick={setPicked} />),
  }
}

function DebtForm({ offer, way, later, onPick }: { offer: DebtOffer; way: Way; later: boolean; onPick: (way: Way) => void }) {
  const { debt, price } = offer
  const options: { way: Way; label: string; hint: string; disabled?: boolean }[] = [
    price === null ? { way: 'tagih', label: `Tagih ${debt} sesi`, hint: 'Harga paket belum diatur.', disabled: true } : { way: 'tagih', label: `Tagih ${debt} sesi, ${rupiah(debt * price)}`, hint: `${rupiah(price)} per sesi: harga paket dibagi ${offer.sessions}.` },
    { way: 'hapus', label: 'Hapus hutangnya', hint: 'Tidak ditagih. Alasannya masuk audit log.' },
    ...(later ? [{ way: 'nanti' as const, label: 'Putuskan nanti', hint: 'Hutangnya tetap terlihat di Kartu siswa dan laporan Sisa sesi.' }] : []),
  ]
  return (
    <fieldset className="space-y-3 rounded-lg border border-warning/40 bg-warning/10 p-4">
      <legend className="sr-only">Hutang sesi</legend>
      <p className="text-sm font-medium">Masih hutang {debt} sesi, sejak {fullDate(offer.since!)}</p>
      {options.map(option => (
        <label key={option.way} className={cn('flex items-start gap-2 text-sm', option.disabled && 'text-muted-foreground')}>
          <input type="radio" name="debt" value={option.way} checked={way === option.way} disabled={option.disabled} onChange={() => onPick(option.way)} className="mt-0.5 size-4 shrink-0 accent-primary" />
          <span>{option.label}<span className="block text-xs text-muted-foreground">{option.hint}</span></span>
        </label>
      ))}
      {way === 'hapus' && <Field label="Alasan" htmlFor="debt-reason"><Input id="debt-reason" name="debtReason" required maxLength={300} /></Field>}
    </fieldset>
  )
}

/** For an enrollment that has ended: its owed sessions are billed or dropped. */
export function SettleDebtDialog({ enrollment, onClose }: { enrollment: Pick<Enrollment, 'id' | 'programName'>; onClose: () => void }) {
  const debt = useDebtChoice(enrollment.id, true, false)
  return (
    <FormDialog title="Selesaikan hutang sesi" description={debt.offer ? `${debt.offer.studentName}, ${debt.offer.programName}` : enrollment.programName} submit="Simpan" busyLabel="Menyimpan…" canSubmit={debt.open} onClose={onClose}
      onSubmit={async (data) => {
        const made = await request<RefillResult>(`/api/bimbel/enrollments/${enrollment.id}/debt`, 'POST', debt.input(data))
        toast.success(made.owed ? 'Hutang sesi ditagih.' : 'Hutang sesi selesai.')
        onClose()
      }}>
      {debt.form}
    </FormDialog>
  )
}
