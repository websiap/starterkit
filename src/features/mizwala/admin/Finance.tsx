/** @jsxImportSource react */
// Kas: cash books (opening balance, income and expense lines) shown on "Laporan kas" slides and by {kas}.
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { BOOK_NAME_MAX, LINE_NOTE_MAX, type Books } from '../contract'
import { longDate, rupiah, type BookSummary } from '../lib/info'

const BOOKS = '/api/admin/mizwala/info/books'
const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm'
const failed = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')
const digits = (text: string) => Number(text.replace(/\D/g, '') || 0)
const money = (n: number) => n ? n.toLocaleString('id-ID') : ''

function BookForm({ book, onDone }: { book?: BookSummary; onDone: (id: number) => void }) {
  const [name, setName] = useState(book?.name ?? '')
  const [opening, setOpening] = useState(book?.opening ?? 0)
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const saved = await request<BookSummary>(book ? `${BOOKS}/${book.id}` : BOOKS, book ? 'PATCH' : 'POST', { name, opening })
      toast.success(book ? 'Buku disimpan.' : 'Buku dibuat.')
      onDone(saved.id)
    } catch (error) { failed(error) } finally { setBusy(false) }
  }
  return <form onSubmit={submit}><fieldset disabled={busy} className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
    <div className="space-y-1"><Label htmlFor={`book-name-${book?.id ?? 'new'}`}>Nama buku</Label><Input id={`book-name-${book?.id ?? 'new'}`} required maxLength={BOOK_NAME_MAX} value={name} onChange={e => setName(e.target.value)} placeholder="Kas masjid" /></div>
    <div className="space-y-1"><Label htmlFor={`book-opening-${book?.id ?? 'new'}`}>Saldo awal (Rp)</Label><Input id={`book-opening-${book?.id ?? 'new'}`} inputMode="numeric" value={money(opening)} onChange={e => setOpening(digits(e.target.value))} placeholder="0" /></div>
    <Button type="submit">{book ? 'Simpan' : 'Buat buku'}</Button>
  </fieldset></form>
}

function BookDetail({ id, onDeleted }: { id: number; onDeleted: () => void }) {
  const { data: book } = useQuery<BookSummary>({ queryKey: [`${BOOKS}/${id}`] })
  const [line, setLine] = useState({ date: new Date().toLocaleDateString('sv'), kind: 'in' as 'in' | 'out', amount: 0, note: '' })
  const [busy, setBusy] = useState(false)
  if (!book) return <p role="status" className="text-sm text-muted-foreground">Memuat…</p>

  async function add(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try { await request(`${BOOKS}/${id}/lines`, 'POST', line); toast.success('Baris ditambahkan.'); setLine({ ...line, amount: 0, note: '' }) } catch (error) { failed(error) } finally { setBusy(false) }
  }
  async function removeBook() {
    if (!window.confirm(`Hapus buku "${book!.name}" beserta semua barisnya?`)) return
    try { await request(`${BOOKS}/${id}`, 'DELETE'); toast.success('Buku dihapus.'); onDeleted() } catch (error) { failed(error) }
  }

  return <div className="space-y-6">
    <Card><CardHeader><CardTitle>{book.name}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-3 text-sm sm:grid-cols-4">{[['Saldo awal', book.opening], ['Pemasukan', book.income], ['Pengeluaran', book.expense], ['Saldo', book.balance]].map(([label, value]) =>
          <div key={label} className="rounded-md border p-3"><dt className="text-muted-foreground">{label}</dt><dd className={`mt-1 font-semibold tabular-nums ${label === 'Saldo' ? 'text-lg' : ''}`}>{rupiah(value as number)}</dd></div>)}</dl>
        <BookForm key={`${book.id}-${book.name}-${book.opening}`} book={book} onDone={() => {}} />
        <Button variant="ghost" size="sm" className="-ml-2 text-destructive" onClick={() => void removeBook()}>Hapus buku</Button>
      </CardContent></Card>
    <Card><CardHeader><CardTitle>Pemasukan dan pengeluaran</CardTitle><CardDescription>Empat baris terbaru juga tampil di slide.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={add}><fieldset disabled={busy} className="grid gap-3 sm:grid-cols-[10rem_10rem_10rem_1fr_auto] sm:items-end">
          <div className="space-y-1"><Label htmlFor="line-date">Tanggal</Label><Input id="line-date" type="date" required value={line.date} onChange={e => setLine({ ...line, date: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="line-kind">Jenis</Label><select id="line-kind" className={selectClass} value={line.kind} onChange={e => setLine({ ...line, kind: e.target.value as 'in' | 'out' })}><option value="in">Pemasukan</option><option value="out">Pengeluaran</option></select></div>
          <div className="space-y-1"><Label htmlFor="line-amount">Jumlah (Rp)</Label><Input id="line-amount" inputMode="numeric" required value={money(line.amount)} onChange={e => setLine({ ...line, amount: digits(e.target.value) })} /></div>
          <div className="space-y-1"><Label htmlFor="line-note">Keterangan</Label><Input id="line-note" required maxLength={LINE_NOTE_MAX} value={line.note} onChange={e => setLine({ ...line, note: e.target.value })} placeholder="Infaq Jumat" /></div>
          <Button type="submit">Tambah</Button>
        </fieldset></form>
        <ul className="divide-y rounded-md border text-sm">{book.lines.length ? book.lines.map(l => <li key={l.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
          <span className="w-44 text-muted-foreground">{longDate(l.date)}</span><span className="flex-1">{l.note}</span>
          <span className={`tabular-nums ${l.kind === 'in' ? 'text-emerald-600 dark:text-emerald-400' : ''}`}>{l.kind === 'in' ? '+' : '−'}{rupiah(l.amount)}</span>
          <Button variant="ghost" size="sm" onClick={() => { if (window.confirm('Hapus baris ini?')) void request(`/api/admin/mizwala/info/lines/${l.id}`, 'DELETE').catch(failed) }}>Hapus</Button>
        </li>) : <li className="px-3 py-3 text-muted-foreground">Belum ada baris.</li>}</ul>
      </CardContent></Card>
  </div>
}

export default function FinanceTab() {
  const { data } = useQuery<Books>({ queryKey: [BOOKS] })
  const [chosen, setChosen] = useState<number | null>(null)
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Memuat…</p>
  const current = data.books.find(b => b.id === chosen) ?? data.books[0]
  return <div className="space-y-6">
    <Card><CardHeader><CardTitle>Buku kas</CardTitle><CardDescription>Misalnya kas masjid, kas pembangunan, kas yatim. Kode <code>{'{kas}'}</code> menampilkan saldo buku pertama.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        {data.books.length > 0 && <div className="flex flex-wrap gap-2" role="group" aria-label="Pilih buku">{data.books.map(b =>
          <Button key={b.id} type="button" size="sm" variant={b.id === current?.id ? 'default' : 'outline'} aria-pressed={b.id === current?.id} onClick={() => setChosen(b.id)}>{b.name} · {rupiah(b.balance)}</Button>)}</div>}
        <BookForm onDone={setChosen} />
      </CardContent></Card>
    {current && <BookDetail key={current.id} id={current.id} onDeleted={() => setChosen(null)} />}
  </div>
}
