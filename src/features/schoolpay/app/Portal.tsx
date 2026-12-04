/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ExternalLink, FileText, Landmark, PiggyBank, Send, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import type { ListPage } from '@/features/list/contract'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { queryClient, request } from '@/ui/shared'
import { REQUEST_STATUS_LABEL, rupiah, type GuardianChild, type GuardianStudent, type RequestRow, type RequestStatus } from '../contract'
import { Field } from './fields'
import { LineBadge, Money } from './labels'

const STATUS_CLASS: Record<RequestStatus, string> = {
  menunggu: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300',
  disetujui: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300',
  ditolak: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300',
  dibatalkan: '',
}
export const RequestBadge = ({ status }: { status: RequestStatus }) => <Badge variant="outline" className={`whitespace-nowrap ${STATUS_CLASS[status]}`}>{REQUEST_STATUS_LABEL[status]}</Badge>
const stamp = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

/** Beranda of a guardian: each linked student with what is left and their savings. */
export function PortalHome() {
  const query = useQuery<{ items: GuardianChild[] }>({ queryKey: ['/api/schoolpay/portal/children'] })
  if (query.isLoading) return <Skeleton className="h-40 w-full" />
  const items = query.data?.items ?? []
  return (
    <div className="space-y-6">
      <PageHeader title="Beranda" description="Tagihan, kuitansi, dan tabungan anak Anda. Bayar lewat transfer lalu unggah buktinya; petugas sekolah akan memverifikasi." />
      {items.length === 0 ? <EmptyState title="Belum ada siswa tertaut" description="Hubungi bendahara sekolah." /> : (
        <div className="grid gap-3 sm:grid-cols-2">
          {items.map(({ student, remaining, savings, pending }) => (
            <Link key={student.id} to={`/app/anak/${student.id}`} className="block rounded-lg border bg-card p-4 transition-colors hover:bg-accent">
              <p className="font-semibold">{student.name}</p>
              <p className="text-sm text-muted-foreground">NIS {student.nis} · {student.className ?? 'tanpa kelas'}</p>
              <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <div><p className="text-muted-foreground">Sisa tagihan</p><p className="text-lg font-semibold"><Money value={remaining} /></p></div>
                <div><p className="text-muted-foreground">Tabungan</p><p className="text-lg font-semibold"><Money value={savings} /></p></div>
              </div>
              {pending > 0 && <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">{pending} transfer menunggu verifikasi</p>}
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

function TransferDialog({ data, onClose }: { data: GuardianStudent; onClose: () => void }) {
  const pending = new Set(data.pendingLines)
  const open = data.invoices.flatMap(invoice => invoice.lines.filter(line => line.remaining > 0).map(line => ({ ...line, typeName: invoice.typeName, yearName: invoice.yearName })))
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [methodId, setMethodId] = useState(data.methods.length === 1 ? String(data.methods[0]!.id) : '')
  const [file, setFile] = useState<File | null>(null)
  const total = open.filter(line => picked.has(line.id)).reduce((sum, line) => sum + line.remaining, 0)
  return (
    <FormDialog title="Bayar lewat transfer" description="Centang tagihan yang dibayar (penuh), transfer sejumlah totalnya, lalu unggah foto atau PDF bukti transfer."
      submit={`Kirim (${rupiah(total)})`} busyLabel="Mengirim…" canSubmit={picked.size > 0 && !!methodId && !!file} onClose={onClose}
      onSubmit={async (form) => {
        const body = new FormData()
        body.set('studentId', String(data.student.id)); body.set('methodId', methodId); body.set('lineIds', [...picked].join(','))
        body.set('note', String(form.get('note') ?? '')); body.set('file', file!)
        const response = await fetch('/api/schoolpay/requests', { method: 'POST', body })
        const result = await response.json<{ error?: string }>().catch(() => ({ error: 'Gagal mengirim.' }))
        if (!response.ok) throw new Error(result.error ?? 'Gagal mengirim.')
        await queryClient.invalidateQueries()
        toast.success('Bukti transfer terkirim. Petugas akan memverifikasi.')
        onClose()
      }}>
      {data.bankAccounts && <div className="flex gap-2 rounded-md bg-muted p-3 text-sm"><Landmark className="mt-0.5 size-4 shrink-0" /><p className="whitespace-pre-line">{data.bankAccounts}</p></div>}
      <div className="max-h-60 space-y-1 overflow-auto rounded-md border p-2">
        {open.map(line => {
          const busy = pending.has(line.id)
          return (
            <label key={line.id} className={`flex items-center gap-3 rounded px-1 py-1 text-sm ${busy ? 'opacity-60' : 'cursor-pointer hover:bg-accent'}`}>
              <Checkbox checked={picked.has(line.id)} disabled={busy} onCheckedChange={(checked) => setPicked(current => { const next = new Set(current); if (checked === true) next.add(line.id); else next.delete(line.id); return next })} />
              <span className="flex-1">{line.typeName} {line.label}{busy && <span className="block text-xs text-muted-foreground">menunggu verifikasi</span>}</span>
              <Money value={line.remaining} />
            </label>
          )
        })}
      </div>
      <Field label="Rekening tujuan" htmlFor="tr-method">
        <Select value={methodId} onValueChange={setMethodId}>
          <SelectTrigger id="tr-method" className="w-full"><SelectValue placeholder="Pilih rekening" /></SelectTrigger>
          <SelectContent>{data.methods.map(m => <SelectItem key={m.id} value={String(m.id)}>{m.name}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Field label="Bukti transfer" htmlFor="tr-file" hint="Foto (JPG, PNG, WebP; paling besar 5 MB) atau PDF (10 MB).">
        <Input id="tr-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
      </Field>
      <Field label="Catatan" htmlFor="tr-note"><Input id="tr-note" name="note" maxLength={300} placeholder="Nama pengirim, bank asal…" autoComplete="off" /></Field>
    </FormDialog>
  )
}

/** One linked student for the guardian: invoices with each month's state, receipts, savings, and paying by transfer. */
export function PortalStudent() {
  const { id } = useParams()
  const query = useQuery<GuardianStudent>({ queryKey: [`/api/schoolpay/portal/students/${id}`] })
  const [paying, setPaying] = useState(false)
  if (query.isLoading) return <Skeleton className="h-60 w-full" />
  const data = query.data
  if (!data) return <EmptyState title="Siswa tidak ditemukan" description={query.error?.message} />
  const remaining = data.invoices.reduce((sum, invoice) => sum + invoice.lines.reduce((s, line) => s + Math.max(0, line.remaining), 0), 0)
  // Overpaid lines read as "Lunas" to a guardian; the credit is said once, as the school's to settle (SPEC 6.4).
  const credit = data.invoices.reduce((sum, invoice) => sum + invoice.lines.reduce((s, line) => s + Math.max(0, -line.remaining), 0), 0)
  return (
    <div className="space-y-6">
      <PageHeader title={data.student.name} back={{ to: '/app', label: 'Beranda' }} description={`NIS ${data.student.nis} · ${data.student.className ?? 'tanpa kelas'}`}
        actions={<Button onClick={() => setPaying(true)} disabled={remaining === 0 || data.methods.length === 0}><Send />Bayar lewat transfer</Button>} />
      <div className="grid grid-cols-2 gap-3">
        <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">Sisa tagihan</p><p className="text-xl font-semibold"><Money value={remaining} /></p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-sm text-muted-foreground">Tabungan</p><p className="text-xl font-semibold"><Money value={data.savings.balance} /></p></CardContent></Card>
      </div>
      {credit > 0 && <p className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200">Ada kelebihan bayar <Money value={credit} className="font-semibold" /> (misalnya karena tarif turun atau beasiswa). Sekolah akan memperhitungkannya ke tagihan lain, menyetorkannya ke tabungan, atau mengembalikannya. Tanyakan ke bagian keuangan bila perlu.</p>}
      <section className="space-y-3">
        <h2 className="font-semibold">Tagihan</h2>
        {data.invoices.length === 0 ? <EmptyState title="Belum ada tagihan" /> : data.invoices.map(invoice => (
          <Card key={invoice.id}>
            <CardHeader className="pb-2"><CardTitle className="text-base">{invoice.typeName} <span className="font-normal text-muted-foreground">{invoice.yearName}</span></CardTitle>
              <p className="text-sm text-muted-foreground">Tagihan <Money value={invoice.tariff} /> · dibayar <Money value={invoice.paid} /></p></CardHeader>
            <CardContent className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
              {invoice.lines.map(line => (
                <div key={line.id} className="flex items-center justify-between gap-2 border-b py-1.5 text-sm last:border-0">
                  <span>{line.label}<span className="block text-xs text-muted-foreground"><Money value={line.tariff} />{line.tariff < line.baseTariff && <> · keringanan dari <Money value={line.baseTariff} /></>}</span></span>
                  <LineBadge state={line.state === 'lebih' ? 'lunas' : line.state} />
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </section>
      <section className="space-y-3">
        <h2 className="font-semibold">Kuitansi</h2>
        {data.receipts.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada pembayaran.</p> : (
          <Card><CardContent className="divide-y p-0">
            {data.receipts.map(r => (
              <a key={r.token} href={`/k/${r.token}`} target="_blank" rel="noopener" className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-accent">
                <span><span className="font-medium">{r.number}</span>{r.voided && <Badge variant="secondary" className="ml-2">Batal</Badge>}<span className="block text-xs text-muted-foreground">{r.date} · {r.methodName}</span></span>
                <span className="flex items-center gap-2"><Money value={r.total} className={r.voided ? 'line-through' : undefined} /><ExternalLink className="size-4 text-muted-foreground" /></span>
              </a>
            ))}
          </CardContent></Card>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="flex items-center gap-2 font-semibold"><PiggyBank className="size-4" />Tabungan</h2>
        {data.savings.entries.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada catatan tabungan.</p> : (
          <Card><CardContent className="divide-y p-0">
            {data.savings.entries.slice(0, 30).map(e => (
              <div key={e.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                <span>{e.type === 'deposit' ? 'Setor' : 'Tarik'}<span className="block text-xs text-muted-foreground">{e.date} · {e.number}</span></span>
                <span className="text-right"><span className={e.type === 'deposit' ? 'text-emerald-700 dark:text-emerald-400' : undefined}>{e.type === 'deposit' ? '+' : '−'}<Money value={e.amount} /></span><span className="block text-xs text-muted-foreground">saldo <Money value={e.balance ?? 0} /></span></span>
              </div>
            ))}
          </CardContent></Card>
        )}
      </section>
      {paying && <TransferDialog data={data} onClose={() => setPaying(false)} />}
    </div>
  )
}

/** The guardian's transfer requests and their state; a pending one can be withdrawn. */
export function MyTransfers() {
  const query = useQuery<ListPage<RequestRow>>({ queryKey: ['/api/schoolpay/requests?size=50'] })
  const [cancel, setCancel] = useState<RequestRow | null>(null)
  if (query.isLoading) return <Skeleton className="h-40 w-full" />
  const items = query.data?.items ?? []
  return (
    <div className="space-y-6">
      <PageHeader title="Transfer saya" description="Bukti transfer yang Anda kirim dan hasil verifikasinya." />
      {items.length === 0 ? <EmptyState icon={FileText} title="Belum ada transfer" description="Buka halaman anak Anda lalu pilih Bayar lewat transfer." /> : (
        <Card><CardContent className="divide-y p-0">
          {items.map(row => (
            <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="min-w-0"><Link className="font-medium underline-offset-4 hover:underline" to={`/app/transfer/${row.id}`}>{row.studentName}</Link><span className="block text-xs text-muted-foreground">{stamp.format(new Date(row.createdAt))} · {row.methodName}</span></span>
              <span className="flex items-center gap-2"><Money value={row.total} /><RequestBadge status={row.status} />
                {row.status === 'menunggu' && <Button variant="ghost" size="sm" onClick={() => setCancel(row)}><Undo2 />Batalkan</Button>}</span>
            </div>
          ))}
        </CardContent></Card>
      )}
      {cancel && <ConfirmDialog open onOpenChange={(open) => { if (!open) setCancel(null) }} title="Batalkan transfer ini?" description={`Permintaan ${rupiah(cancel.total)} untuk ${cancel.studentName} tidak akan diverifikasi.`} confirmLabel="Batalkan" destructive
        onConfirm={async () => { await request(`/api/schoolpay/requests/${cancel.id}/cancel`, 'POST', {}); toast.success('Permintaan dibatalkan.'); setCancel(null) }} />}
    </div>
  )
}
