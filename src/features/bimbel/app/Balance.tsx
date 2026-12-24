/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PiggyBank, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { NumberInput } from '@/ui/NumberInput'
import { StatCard } from '@/ui/StatCard'
import { request } from '@/ui/shared'
import { BALANCE_LABEL, rupiah, type BalanceEntry, type CreditNote, type CreditResult, type InvoiceDetail, type OpenInvoices } from '../contract'
import { BigMoney, Field } from './fields'
import { fullDate } from './labels'
import { useDefaults } from './me'
import { UsedWarning } from './Packages'

// A student's balance (SPEC 6.11): on the student card, in the pay sheet, and in the drawer of an invoice.

type Person = { id: number; name: string }

const Money = ({ label, value }: { label: string; value: number }) => <div className="flex justify-between gap-4"><span>{label}</span><span className="whitespace-nowrap tabular-nums">{rupiah(value)}</span></div>

/** `Pakai saldo`: fills the open invoices, oldest due first; each amount can be changed. */
export function UseBalanceDialog({ student, onClose }: { student: Person; onClose: () => void }) {
  const data = useQuery<OpenInvoices>({ queryKey: [`/api/bimbel/students/${student.id}/invoices`], gcTime: 0 }).data
  const [amounts, setAmounts] = useState<Record<number, number | null>>({})
  let left = data?.balance ?? 0
  const rows = (data?.items ?? []).map((invoice) => {
    const suggested = Math.min(left, invoice.owed)
    left -= suggested
    return { invoice, amount: amounts[invoice.id] === undefined ? suggested : amounts[invoice.id]! }
  })
  const chosen = rows.filter(row => row.amount)
  const total = chosen.reduce((sum, row) => sum + row.amount!, 0)
  return (
    <FormDialog title="Pakai saldo" description={data ? `${student.name} punya saldo ${rupiah(data.balance)}.` : 'Memuat tagihan…'} submit={`Pakai${total ? ` ${rupiah(total)}` : ' saldo'}`} busyLabel="Menyimpan…" canSubmit={!!data} onClose={onClose}
      onSubmit={async () => {
        await request(`/api/bimbel/students/${student.id}/use-balance`, 'POST', { invoices: chosen.map(({ invoice, amount }) => ({ invoiceId: invoice.id, amount })) })
        toast.success('Saldo dipakai. Tidak ada entri kas baru, karena uangnya sudah tercatat saat diterima.')
        onClose()
      }}>
      {!data ? <Skeleton className="h-24 w-full" /> : (
        <ul className="max-h-[50vh] divide-y overflow-y-auto rounded-md border">
          {rows.map(({ invoice, amount }) => (
            <li key={invoice.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
              <label className="min-w-0 flex-1 basis-40" htmlFor={`use-${invoice.id}`}>{invoice.lines.map(line => <span key={line.id} className="block font-medium">{line.description}</span>)}
                <span className="block text-xs text-muted-foreground">sisa {rupiah(invoice.owed)}, jatuh tempo {fullDate(invoice.dueOn)}</span></label>
              <NumberInput id={`use-${invoice.id}`} className="w-36" prefix="Rp" value={amount} min={0} max={invoice.owed} onChange={value => setAmounts(current => ({ ...current, [invoice.id]: value }))} />
            </li>
          ))}
        </ul>
      )}
    </FormDialog>
  )
}

/** `Kembalikan saldo`. Central admin only. */
export function RefundDialog({ student, balance, onClose }: { student: Person; balance: number; onClose: () => void }) {
  const today = useDefaults()?.today ?? ''
  const [amount, setAmount] = useState<number | null>(balance)
  const [date, setDate] = useState('')
  return (
    <FormDialog title="Kembalikan saldo" description={`Saldo ${student.name}: ${rupiah(balance)}. Masuk buku kas cabang sebagai kas keluar, kategori Pengembalian.`} submit="Kembalikan" busyLabel="Menyimpan…" onClose={onClose}
      onSubmit={async (data) => {
        await request(`/api/bimbel/students/${student.id}/refund`, 'POST', { amount, date: date || today, note: data.get('note') })
        toast.success('Uang dikembalikan dan tercatat sebagai kas keluar.')
        onClose()
      }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nominal" htmlFor="refund-amount"><NumberInput id="refund-amount" prefix="Rp" value={amount} min={1} max={balance} onChange={setAmount} /></Field>
        <Field label="Tanggal" htmlFor="refund-date"><Input id="refund-date" type="date" value={date || today} max={today} onChange={e => setDate(e.target.value)} required /></Field>
      </div>
      <Field label="Keterangan" htmlFor="refund-note"><Input id="refund-note" name="note" maxLength={300} placeholder="Tunai ke Ibu…" /></Field>
    </FormDialog>
  )
}

/** Undoes a use of balance or a refund. Central admin only. */
export function UndoDialog({ entry, studentName, onClose }: { entry: { id: number; kind: 'pakai' | 'kembali'; amount: number; used: number }; studentName: string; onClose: () => void }) {
  const use = entry.kind === 'pakai'
  return (
    <FormDialog title={use ? 'Batalkan pemakaian saldo' : 'Batalkan pengembalian'} submit={use ? 'Batalkan pemakaian' : 'Batalkan pengembalian'} busyLabel="Membatalkan…" destructive onClose={onClose}
      description={`${rupiah(entry.amount)} kembali ke saldo ${studentName} dan ${use ? 'tagihannya terbuka lagi' : 'entri kas keluarnya dicoret'}.`}
      onSubmit={async (data) => {
        await request(`/api/bimbel/balance/${entry.id}/undo`, 'POST', { reason: data.get('reason') })
        toast.success(use ? 'Pemakaian dibatalkan; saldonya kembali.' : 'Pengembalian dibatalkan.')
        onClose()
      }}>
      <UsedWarning used={entry.used} />
      <Field label="Alasan" htmlFor="undo-reason"><Input id="undo-reason" name="reason" required maxLength={300} /></Field>
    </FormDialog>
  )
}

// ---------- Credit notes ----------

/** `Nota kredit` on one line of an invoice, with what it does to the invoice and the balance. Central admin only. */
export function CreditNoteDialog({ invoice, line, onClose }: { invoice: InvoiceDetail; line: InvoiceDetail['lines'][number]; onClose: () => void }) {
  const max = line.amount - line.credited, owed = max - line.paid
  // On a package it starts at the value of what was not used.
  const pack = line.pack, unused = pack?.unused ?? 0
  const [amount, setAmount] = useState<number | null>(pack?.used ? Math.min(max, unused * Math.floor(line.amount / pack.sessions)) || null : max)
  const [sessions, setSessions] = useState<number | null>(unused)
  const cut = Math.min(amount ?? 0, owed)
  const all = amount === max
  return (
    <FormDialog title="Nota kredit" description={`${line.description}, ${invoice.studentName}, ${invoice.number}.`} submit="Buat nota kredit" busyLabel="Menyimpan…" onClose={onClose}
      onSubmit={async (data) => {
        const { toBalance } = await request<CreditResult>(`/api/bimbel/invoice-lines/${line.id}/credit-notes`, 'POST', { amount, sessions: !pack ? undefined : all ? unused : sessions, reason: data.get('reason') })
        toast.success(toBalance ? `Nota kredit dibuat. ${rupiah(toBalance)} masuk saldo.` : 'Nota kredit dibuat. Sisa tagihan berkurang.')
        onClose()
      }}>
      <div className="space-y-1 rounded-md border p-3 text-sm"><Money label="Nilai baris" value={max} /><Money label="Sudah dibayar" value={line.paid} /><Money label="Sisa" value={owed} /></div>
      <Field label="Dikurangi sebesar" htmlFor="note-amount"><NumberInput id="note-amount" prefix="Rp" value={amount} min={1} max={max} onChange={setAmount} /></Field>
      {pack && <Field label="Sesi yang dibatalkan" htmlFor="note-sessions" hint={all && unused > 0 ? `Seluruh nilainya dikurangi, jadi ${unused} sesi yang belum dipakai ikut batal.` : `Paling banyak ${unused} sesi yang belum dipakai.`}><NumberInput id="note-sessions" value={all ? unused : sessions} min={0} max={unused} disabled={all} onChange={setSessions} /></Field>}
      <div className="space-y-1 rounded-md bg-muted/60 p-3 text-sm" aria-live="polite">
        {(amount ?? 0) > max ? <p className="text-destructive">Nominal melebihi nilai tagihan ini.</p> : <><Money label="Mengurangi sisa tagihan" value={cut} /><Money label="Masuk saldo siswa (sudah dibayar)" value={(amount ?? 0) - cut} /></>}
      </div>
      <Field label="Alasan" htmlFor="note-reason" hint="Kwitansi yang sudah terbit tidak berubah."><Input id="note-reason" name="reason" required maxLength={300} /></Field>
    </FormDialog>
  )
}

/** `used`: sessions used on the invoice, when what the note took off will be owed again. */
export function VoidCreditNoteDialog({ note, used, onClose }: { note: CreditNote; used: number; onClose: () => void }) {
  return (
    <FormDialog title="Batalkan nota kredit" submit="Batalkan nota kredit" busyLabel="Membatalkan…" destructive onClose={onClose}
      description={`Tagihan kembali seperti sebelum dikurangi ${rupiah(note.amount)}.${note.toBalance ? ` ${rupiah(note.toBalance)} diambil lagi dari saldo.` : ''}${note.sessions ? ` ${note.sessions} sesi yang dibatalkan kembali.` : ''}`}
      onSubmit={async (data) => { await request(`/api/bimbel/credit-notes/${note.id}/void`, 'POST', { reason: data.get('reason') }); toast.success('Nota kredit dibatalkan.'); onClose() }}>
      <UsedWarning used={used} />
      <Field label="Alasan" htmlFor="void-note-reason"><Input id="void-note-reason" name="reason" required maxLength={300} /></Field>
    </FormDialog>
  )
}

// ---------- On the student card ----------

/** `Saldo` on the student card, with what can be done with it. */
export function BalanceStat({ balance, central, onDeposit, onUse, onRefund }: { balance: number; central: boolean; onDeposit: () => void; /** Not given without an open invoice. */ onUse?: () => void; onRefund: () => void }) {
  return <StatCard className="col-span-2 lg:col-span-1" label="Saldo" value={<BigMoney value={balance} />} hint={
    <span className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" className="text-foreground" onClick={onDeposit}>Setor</Button>
      {balance > 0 && onUse && <Button size="sm" variant="outline" className="text-foreground" onClick={onUse}>Pakai saldo</Button>}
      {balance > 0 && (central ? <Button size="sm" variant="outline" className="text-foreground" onClick={onRefund}>Kembalikan</Button> : <span>Pengembalian hanya oleh Admin Pusat.</span>)}
    </span>
  } />
}

/** `Buku saldo`: every change of the balance, newest first. */
export function Ledger({ entries, onUndo }: { entries: BalanceEntry[]; /** Given to the central admin only. */ onUndo?: (entry: BalanceEntry) => void }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader><TableRow><TableHead>Tanggal</TableHead><TableHead>Keterangan</TableHead><TableHead className="text-right">Masuk/keluar</TableHead><TableHead className="text-right">Saldo</TableHead>{onUndo && <TableHead className="w-12" />}</TableRow></TableHeader>
        <TableBody>{entries.map((entry) => {
          const label = entry.kind === 'pakai' ? 'Batalkan pemakaian' : 'Batalkan pengembalian'
          return (
            <TableRow key={entry.id}>
              <TableCell className="whitespace-nowrap">{fullDate(entry.date)}</TableCell>
              <TableCell className="min-w-40 whitespace-normal"><span className="font-medium">{BALANCE_LABEL[entry.kind]}</span><span className="block text-xs text-muted-foreground">{entry.note}</span></TableCell>
              <TableCell className={entry.delta > 0 ? 'text-right whitespace-nowrap tabular-nums text-success' : 'text-right whitespace-nowrap tabular-nums'}>{entry.delta > 0 ? '+' : '−'}{rupiah(Math.abs(entry.delta))}</TableCell>
              <TableCell className="text-right whitespace-nowrap tabular-nums">{rupiah(entry.balance)}</TableCell>
              {onUndo && <TableCell>{entry.undoable && <Button size="icon" variant="ghost" aria-label={label} title={label} onClick={() => onUndo(entry)}><Undo2 /></Button>}</TableCell>}
            </TableRow>
          )
        })}</TableBody>
      </Table>
    </div>
  )
}

/** In a dialog that lets a student go: the balance that is left, or nothing. */
export function BalanceLeft({ studentId }: { studentId: number }) {
  const balance = useQuery<OpenInvoices>({ queryKey: [`/api/bimbel/students/${studentId}/invoices`], gcTime: 0 }).data?.balance ?? 0
  return balance > 0 && <p className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><PiggyBank className="mt-0.5 size-4 shrink-0" />Saldo {rupiah(balance)} masih tersimpan dan tidak dikembalikan otomatis.</p>
}
