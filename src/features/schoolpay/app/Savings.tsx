/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowDownToLine, ArrowUpFromLine, PiggyBank, Printer, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { NumberInput } from '@/ui/NumberInput'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { rupiah, type PaymentMethod, type ReceiptSchool, type SavingsEntry, type SavingsType, type Student, type StudentSavings } from '../contract'
import { rupiahInWords } from '../words'
import { searchStudents } from './Cashier'
import { Field } from './fields'
import { Money } from './labels'
import { useMe } from './me'
import { longDate, PRINT_A5, printSoon } from './ReceiptPage'

function EntryDialog({ student, type, balance, onClose }: { student: Student; type: SavingsType; balance: number; onClose: () => void }) {
  const { me } = useMe()
  const methods = useQuery<{ items: PaymentMethod[] }>({ queryKey: ['/api/schoolpay/methods'] })
  const usable = (methods.data?.items ?? []).filter(m => m.active && (m.kind === 'cash' || m.kind === 'transfer'))
  const [amount, setAmount] = useState<number | null>(null)
  const [methodId, setMethodId] = useState('')
  const method = methodId || (usable[0] ? String(usable[0].id) : '')
  const deposit = type === 'deposit'
  const over = !deposit && amount !== null && amount > balance
  return (
    <FormDialog title={`${deposit ? 'Setor' : 'Tarik'} tabungan ${student.name}`} description={`Saldo sekarang ${rupiah(balance)}.${deposit ? '' : ' Penarikan tidak boleh melebihi saldo.'}`}
      submit={deposit ? 'Simpan setoran' : 'Simpan penarikan'} busyLabel="Menyimpan…" canSubmit={amount !== null && amount > 0 && !over && !!method} onClose={onClose}
      onSubmit={async (data) => {
        await request('/api/schoolpay/savings', 'POST', { studentId: student.id, type, amount, methodId: Number(method), date: data.get('date') || null, note: data.get('note') ?? '' })
        toast.success(deposit ? 'Setoran disimpan.' : 'Penarikan disimpan.')
        onClose()
      }}>
      <Field label="Jumlah" htmlFor="savings-amount" hint={over ? `Melebihi saldo ${rupiah(balance)}.` : amount ? rupiahInWords(amount) : undefined}>
        <NumberInput id="savings-amount" prefix="Rp" value={amount} onChange={setAmount} min={1} autoFocus />
      </Field>
      <Field label="Metode" htmlFor="savings-method">
        <Select value={method} onValueChange={setMethodId}>
          <SelectTrigger id="savings-method"><SelectValue placeholder="Pilih metode" /></SelectTrigger>
          <SelectContent>{usable.map(m => <SelectItem key={m.id} value={String(m.id)}>{m.name}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      {me?.role === 'bendahara' && <Field label="Tanggal" htmlFor="savings-date" hint="Kosong: hari ini."><Input id="savings-date" name="date" type="date" max={me.today} /></Field>}
      <Field label="Catatan" htmlFor="savings-note"><Input id="savings-note" name="note" maxLength={300} autoComplete="off" /></Field>
    </FormDialog>
  )
}

/** What the print area holds: one entry's slip or the statement of the period on screen. */
type Printing = { slip: SavingsEntry; reprint: boolean } | { statement: true }

function PrintArea({ data, school, printing, from, to }: { data: StudentSavings; school: ReceiptSchool; printing: Printing | null; from: string; to: string }) {
  if (!printing) return null
  const head = <header><h2 className="text-lg font-semibold">{school.schoolName}</h2>{school.schoolAddress && <p className="text-zinc-500">{school.schoolAddress}</p>}</header>
  const who = <p>{data.student.name} ({data.student.nis}){data.student.className ? ` · ${data.student.className}` : ''}</p>
  if ('slip' in printing) {
    const e = printing.slip
    return (
      <article id="print" className="hidden space-y-3 bg-white text-sm text-zinc-900 print:block">
        {head}
        <div className="flex justify-between"><p className="font-semibold">BUKTI {e.type === 'deposit' ? 'SETORAN' : 'PENARIKAN'} TABUNGAN</p><p>{e.number}{printing.reprint ? ' · CETAK ULANG' : ''}</p></div>
        {e.voided && <p className="font-semibold text-red-800">DIBATALKAN{e.voidReason ? `: ${e.voidReason}` : ''}</p>}
        {who}
        <p>Tanggal {longDate(e.date)} · {e.methodName}</p>
        <p className="text-xl font-bold">{rupiah(e.amount)}</p><p className="text-xs italic text-zinc-500">{rupiahInWords(e.amount)}</p>
        {e.balance !== null && <p>Saldo setelah transaksi: {rupiah(e.balance)}</p>}
        {e.note && <p className="text-zinc-500">Catatan: {e.note}</p>}
        <p className="pt-8 text-right">Petugas: {e.recordedBy ?? '–'}</p>
      </article>
    )
  }
  const rows = data.entries.filter(e => !e.voided)
  return (
    <article id="print" className="hidden space-y-3 bg-white text-xs text-zinc-900 print:block">
      {head}
      <p className="text-sm font-semibold">REKENING TABUNGAN</p>
      {who}
      <p>Periode {from ? longDate(from) : 'awal'} s.d. {to ? longDate(to) : 'sekarang'}</p>
      <table className="w-full border-collapse">
        <thead><tr className="border-b text-left"><th className="py-1">Tanggal</th><th>Nomor</th><th className="text-right">Setor</th><th className="text-right">Tarik</th><th className="text-right">Saldo</th></tr></thead>
        <tbody>
          <tr className="border-b border-zinc-100"><td className="py-1" colSpan={4}>Saldo awal</td><td className="text-right">{rupiah(data.opening)}</td></tr>
          {rows.map(e => <tr key={e.id} className="border-b border-zinc-100"><td className="py-1">{e.date}</td><td>{e.number}</td><td className="text-right">{e.type === 'deposit' ? rupiah(e.amount) : ''}</td><td className="text-right">{e.type === 'withdrawal' ? rupiah(e.amount) : ''}</td><td className="text-right">{rupiah(e.balance ?? 0)}</td></tr>)}
        </tbody>
      </table>
      <p className="text-sm">Saldo akhir: <strong>{rupiah(rows.at(-1)?.balance ?? data.opening)}</strong></p>
    </article>
  )
}

/** One student's savings (SPEC 8): balance, history with running balance, deposits, withdrawals, voids, slips and a statement. */
export function SavingsPanel({ studentId, named = false }: { studentId: number; /** Show whose savings these are (the savings page). */ named?: boolean }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const period = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString()
  const query = useQuery<StudentSavings>({ queryKey: [`/api/schoolpay/students/${studentId}/savings${period ? `?${period}` : ''}`] })
  const [dialog, setDialog] = useState<{ type?: SavingsType; void?: SavingsEntry } | null>(null)
  const [printing, setPrinting] = useState<Printing | null>(null)
  if (query.isLoading) return <Skeleton className="h-60 w-full" />
  const data = query.data
  if (!data) return <EmptyState title="Tabungan tidak bisa dibuka" description={query.error?.message} />

  async function slip(entry: SavingsEntry) {
    try {
      const { printed } = await request<{ printed: number }>(`/api/schoolpay/savings/${entry.id}/printed`, 'POST', {})
      setPrinting({ slip: entry, reprint: printed > 0 })
      printSoon()
    } catch (error) { toast.error((error as Error).message) }
  }
  const newest = [...data.entries].reverse()

  return (
    <div className="space-y-4">
      <style>{PRINT_A5}</style>
      <Card><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-6">
        <div><p className="text-sm text-muted-foreground">Saldo tabungan{named && <> · <Link className="font-medium text-foreground underline-offset-4 hover:underline" to={`/app/siswa/${data.student.id}`}>{data.student.name}</Link> ({data.student.nis})</>}</p><p className="text-2xl font-semibold"><Money value={data.balance} /></p></div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setDialog({ type: 'deposit' })}><ArrowDownToLine />Setor</Button>
          <Button variant="outline" onClick={() => setDialog({ type: 'withdrawal' })} disabled={data.balance <= 0}><ArrowUpFromLine />Tarik</Button>
        </div>
      </CardContent></Card>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Dari" htmlFor="savings-from"><Input id="savings-from" type="date" className="w-40" value={from} onChange={(event) => setFrom(event.target.value)} /></Field>
        <Field label="Sampai" htmlFor="savings-to"><Input id="savings-to" type="date" className="w-40" value={to} onChange={(event) => setTo(event.target.value)} /></Field>
        <Button variant="outline" onClick={() => { setPrinting({ statement: true }); printSoon() }}><Printer />Cetak rekening</Button>
      </div>
      {newest.length === 0 ? <EmptyState icon={PiggyBank} title="Belum ada catatan" description={period ? 'Tidak ada catatan pada periode ini.' : 'Setoran pertama akan muncul di sini.'} /> : (
        <Card className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead className="pl-4 sm:pl-6">Tanggal</TableHead><TableHead className="hidden sm:table-cell">Nomor</TableHead><TableHead className="text-right">Jumlah</TableHead><TableHead className="hidden text-right sm:table-cell">Saldo</TableHead><TableHead className="w-10 pr-4 sm:pr-6" /></TableRow></TableHeader>
            <TableBody>
              {newest.map(e => (
                <TableRow key={e.id} className={e.voided ? 'text-muted-foreground' : undefined}>
                  <TableCell className="pl-4 sm:pl-6">
                    <div className="whitespace-nowrap">{e.date}</div>
                    <div className="text-xs text-muted-foreground">{e.methodName}{e.transactionNumber ? <> · <Link className="underline" to={`/app/kuitansi/${e.transactionId}`}>{e.transactionNumber}</Link></> : ''}{e.note ? ` · ${e.note}` : ''}</div>
                    <div className="text-xs text-muted-foreground sm:hidden">{e.number}</div>
                    {e.voided && <div className="text-xs">Batal{e.voidReason ? `: ${e.voidReason}` : ''}</div>}
                  </TableCell>
                  <TableCell className="hidden whitespace-nowrap sm:table-cell">{e.number}</TableCell>
                  <TableCell className="text-right">
                    <span className={e.voided ? 'line-through' : e.type === 'deposit' ? 'text-emerald-700 dark:text-emerald-400' : undefined}>{e.type === 'deposit' ? '+' : '−'}<Money value={e.amount} /></span>
                    {e.voided && <Badge variant="secondary" className="ml-2">Batal</Badge>}
                  </TableCell>
                  <TableCell className="hidden text-right sm:table-cell">{e.balance === null ? '–' : <Money value={e.balance} />}</TableCell>
                  <TableCell className="pr-4 sm:pr-6">
                    <RowActions label={`Aksi untuk ${e.number}`}
                      actions={[{ label: e.printed > 0 ? 'Cetak ulang bukti' : 'Cetak bukti', icon: Printer, onSelect: () => void slip(e) }]}
                      danger={e.voidable ? [{ label: 'Batalkan', icon: Undo2, onSelect: () => setDialog({ void: e }) }] : []} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <PrintArea data={data} school={data.school} printing={printing} from={from} to={to} />
      {dialog?.type && <EntryDialog student={data.student} type={dialog.type} balance={data.balance} onClose={() => setDialog(null)} />}
      {dialog?.void && (
        <FormDialog title={`Batalkan ${dialog.void.number}?`} description="Catatan tetap tersimpan dengan tanda batal dan tidak dihitung dalam saldo." submit="Batalkan" busyLabel="Membatalkan…" destructive onClose={() => setDialog(null)}
          onSubmit={async (form) => { await request(`/api/schoolpay/savings/${dialog.void!.id}/void`, 'POST', { reason: form.get('reason') }); toast.success('Catatan dibatalkan.'); setDialog(null) }}>
          <Field label="Alasan" htmlFor="savings-void-reason"><Input id="savings-void-reason" name="reason" required maxLength={300} autoComplete="off" /></Field>
        </FormDialog>
      )}
    </div>
  )
}

/** `/app/tabungan`: pick a student, then their savings. */
export default function Savings() {
  const { me } = useMe()
  const [params, setParams] = useSearchParams()
  const id = Number(params.get('siswa')) || null
  const [picked, setPicked] = useState<ComboboxOption | null>(null)
  if (!me) return <Skeleton className="h-40 w-full" />
  return (
    <div className="space-y-6">
      <PageHeader title="Tabungan" description="Setoran dan penarikan tabungan siswa. Penarikan tidak boleh melebihi saldo; koreksi dilakukan dengan membatalkan." />
      <Field label="Siswa" htmlFor="savings-student" className="max-w-xl">
        <Combobox id="savings-student" value={picked} search={searchStudents} placeholder="Cari nama atau NIS…" clearable
          onChange={(option) => { setPicked(option); setParams(option ? { siswa: option.value } : {}, { replace: true }) }} />
      </Field>
      {id ? <SavingsPanel key={id} studentId={id} named /> : <EmptyState icon={PiggyBank} title="Belum ada siswa dipilih" description="Ketik nama atau NIS siswa untuk membuka tabungannya." />}
    </div>
  )
}
