/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowDownLeft, ArrowUpRight, Ban, BookOpen, Camera, Minus, Plus, Tags, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { NativeSelect } from '@/ui/components/native-select'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { StatCard } from '@/ui/StatCard'
import { request } from '@/ui/shared'
import { DIRECTION_LABEL, METHOD_LABEL, longDate, monthName, rupiah, type CashSummary, type Category, type Direction, type EntryRow, type Method } from '../contract'
import { ErrorBox, Field, Money, MonthSelect } from './bits'
import { useMe } from './me'
import { PHOTO_TYPES, photoUrl, sendPhoto } from './photo'
import { VoidDialog, VoidedBadge } from './pay'

const FACETS = ['arah', 'metode'], EXTRA = ['bulan']
const facets: Facet[] = [
  { id: 'arah', title: 'Jenis', options: [{ value: 'masuk', label: 'Pemasukan' }, { value: 'keluar', label: 'Pengeluaran' }] },
  { id: 'metode', title: 'Cara', options: [{ value: 'tunai', label: 'Tunai' }, { value: 'transfer', label: 'Transfer' }] },
]
const columns: Column<EntryRow>[] = [
  { id: 'date', header: 'Tanggal', sortable: true, cell: row => <div className="whitespace-nowrap">{longDate(row.date)}<div className="text-xs text-muted-foreground">{METHOD_LABEL[row.method]}</div></div> },
  { id: 'amount', header: 'Jumlah', sortable: true, cell: row => <div className="flex flex-wrap items-center gap-2"><Money value={row.direction === 'in' ? row.amount : -row.amount} className={row.voided ? 'text-muted-foreground line-through' : row.direction === 'in' ? 'font-medium text-success' : 'font-medium'} />{row.voided && <VoidedBadge />}</div> },
  { id: 'category', header: 'Kategori', cell: row => row.category },
  { id: 'note', header: 'Catatan', className: 'min-w-48 max-w-80 whitespace-normal', cell: row => <>{row.note || '–'}{row.photo && <> <a className="whitespace-nowrap text-primary underline" href={photoUrl(row.photo)} target="_blank" rel="noreferrer">Lihat foto</a></>}{row.voided && <div className="text-xs text-muted-foreground">Alasan batal: {row.voidReason}</div>}</> },
  { id: 'by', header: 'Dicatat oleh', cell: row => row.by },
]

export const useCash = () => useQuery<CashSummary>({ queryKey: ['/api/bukuwarga/cash'] }).data

export default function Cash() {
  const { can, today } = useMe()
  const cash = useCash()
  const table = useDataTable<EntryRow>({ endpoint: '/api/bukuwarga/cash/entries', facets: FACETS, defaultSort: '-date', extra: EXTRA })
  const [adding, setAdding] = useState<Direction | 'opening' | null>(null)
  const [voiding, setVoiding] = useState<EntryRow | null>(null)
  const [photoFor, setPhotoFor] = useState<EntryRow | null>(null)
  const lockedUntil = cash?.lastClosed ? `${cash.lastClosed}-31` : ''
  const edit = can('cash'), month = today ? monthName(today) : ''
  return <div className="space-y-6">
    <PageHeader title="Kas" description={cash?.opening ? `Dibuka dengan ${rupiah(cash.opening.amount)} pada ${longDate(cash.opening.date)}.` : 'Semua uang masuk dan keluar. Pembayaran iuran tercatat di sini dengan sendirinya.'}
      actions={<>
        <Button asChild variant="outline"><Link to="/app/kas/kategori"><Tags />Kategori</Link></Button>
        {edit && <><Button variant="outline" onClick={() => setAdding('in')}><Plus />Pemasukan</Button><Button onClick={() => setAdding('out')}><Minus />Pengeluaran</Button></>}
      </>} />
    {edit && cash && !cash.opening && !cash.lastClosed && <Alert><BookOpen /><AlertDescription className="flex flex-wrap items-center justify-between gap-3"><span>Saldo awal belum diisi. Hitung uang kas yang ada, lalu catat di sini.</span><Button size="sm" onClick={() => setAdding('opening')}>Isi saldo awal</Button></AlertDescription></Alert>}
    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard label="Saldo kas" icon={Wallet} loading={!cash} value={<Money value={cash?.balance ?? 0} />} />
      <StatCard label={`Masuk ${month}`} icon={ArrowDownLeft} loading={!cash} value={<Money value={cash?.monthIn ?? 0} />} />
      <StatCard label={`Keluar ${month}`} icon={ArrowUpRight} loading={!cash} value={<Money value={cash?.monthOut ?? 0} />} />
    </div>
    <DataTable mobileCards table={table} columns={columns} facets={facets} rowKey={row => row.id} searchPlaceholder="Cari catatan atau kategori…" empty="Belum ada catatan pada bulan ini."
      toolbar={today && <MonthSelect all today={today} value={table.extra.bulan ?? ''} onChange={bulan => table.setExtra({ bulan })} />}
      actions={row => <RowActions label={`Aksi untuk ${row.category} ${longDate(row.date)}`} actions={[{ label: 'Buka pembayaran', hidden: !row.fromPayment, to: `/app/iuran/pembayaran?bulan=${row.date.slice(0, 7)}&q=${encodeURIComponent(row.note.split(',')[0]!)}` },
        { label: row.photo ? 'Ganti foto' : 'Tambah foto', icon: Camera, hidden: !edit || row.voided || row.fromPayment || row.date <= lockedUntil, onSelect: () => setPhotoFor(row) }]}
        danger={[{ label: 'Batalkan catatan', icon: Ban, hidden: !edit || row.voided || row.fromPayment, onSelect: () => setVoiding(row) }]} />} />
    {(adding === 'in' || adding === 'out') && <EntryForm direction={adding} balance={cash?.balance ?? 0} onClose={() => setAdding(null)} />}
    {adding === 'opening' && <OpeningForm onClose={() => setAdding(null)} />}
    {photoFor && <FormDialog title={photoFor.photo ? 'Ganti foto' : 'Tambah foto'} description={`${photoFor.category}, ${rupiah(photoFor.amount)}, ${longDate(photoFor.date)}.`} submit="Simpan foto" busyLabel="Mengunggah…" onClose={() => setPhotoFor(null)}
      onSubmit={async data => { await sendPhoto(`/api/bukuwarga/cash/entries/${photoFor.id}/photo`, data.get('photo') as File); toast.success('Foto tersimpan.'); setPhotoFor(null) }}>
      <Field label="Foto nota atau kuitansi" htmlFor="photo"><Input id="photo" name="photo" type="file" accept={PHOTO_TYPES} required /></Field></FormDialog>}
    {voiding && <VoidDialog title="Batalkan catatan kas?" description={`${voiding.category}, ${rupiah(voiding.amount)}, ${longDate(voiding.date)}. Catatan tetap terlihat dengan tanda dibatalkan.`} url={`/api/bukuwarga/cash/entries/${voiding.id}/void`} onClose={() => setVoiding(null)} />}
  </div>
}

function EntryForm({ direction, balance, onClose }: { direction: Direction; balance: number; onClose: () => void }) {
  const { today } = useMe()
  const { data } = useQuery<{ items: Category[] }>({ queryKey: ['/api/bukuwarga/cash/categories'] })
  const choices = data?.items.filter(row => row.direction === direction && !row.fixed && !row.archived) ?? []
  const [form, setForm] = useState({ date: today, categoryId: 0, amount: null as number | null, method: 'tunai' as Method, note: '' })
  const [photo, setPhoto] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch })
  async function save() {
    setBusy(true); setError('')
    try {
      const { id } = await request<{ id: number }>('/api/bukuwarga/cash/entries', 'POST', { ...form, categoryId: form.categoryId || choices[0]?.id })
      onClose()
      const saved = `${DIRECTION_LABEL[direction]} ${rupiah(form.amount ?? 0)} tercatat`
      // The entry is saved either way; the photo can be added again from its menu.
      const failed = photo && await sendPhoto(`/api/bukuwarga/cash/entries/${id}/photo`, photo).then(() => '', (problem: Error) => problem.message)
      if (failed) toast.warning(`${saved}, tetapi fotonya gagal disimpan.`, { description: failed }); else toast.success(`${saved}.`)
    } catch (problem) { setError((problem as Error).message) }
    finally { setBusy(false) }
  }
  return <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={`Catat ${DIRECTION_LABEL[direction].toLowerCase()}`} dirty={form.amount !== null || form.note !== ''} busy={busy} onSubmit={() => void save()}>
    <ErrorBox message={error} />
    <Field label="Jumlah" htmlFor="amount"><NumberInput id="amount" prefix="Rp" required value={form.amount} onChange={amount => set({ amount })} /></Field>
    {direction === 'out' && (form.amount ?? 0) > balance && <Alert><AlertDescription>Saldo kas akan minus. Saldo sekarang {rupiah(balance)}.</AlertDescription></Alert>}
    <Field label="Kategori" htmlFor="category"><NativeSelect id="category" value={form.categoryId || choices[0]?.id || ''} onChange={e => set({ categoryId: Number(e.target.value) })}>{choices.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</NativeSelect></Field>
    <div className="grid grid-cols-2 gap-4">
      <Field label="Tanggal" htmlFor="date"><Input id="date" type="date" required max={today} value={form.date} onChange={e => set({ date: e.target.value })} /></Field>
      <Field label="Cara" htmlFor="method"><NativeSelect id="method" value={form.method} onChange={e => set({ method: e.target.value as Method })}><option value="tunai">Tunai</option><option value="transfer">Transfer</option></NativeSelect></Field>
    </div>
    <Field label="Catatan" htmlFor="note"><Input id="note" maxLength={200} value={form.note} onChange={e => set({ note: e.target.value })} placeholder={direction === 'out' ? 'Misalnya: sapu dan tempat sampah' : 'Misalnya: sumbangan warga blok B'} /></Field>
    <Field label="Foto nota" htmlFor="entry-photo" hint="Boleh kosong. Hanya pengurus yang bisa melihatnya."><Input id="entry-photo" type="file" accept={PHOTO_TYPES} onChange={e => setPhoto(e.target.files?.[0] ?? null)} /></Field>
  </FormSheet>
}

export function OpeningForm({ onClose }: { onClose: () => void }) {
  const { today } = useMe()
  const [amount, setAmount] = useState<number | null>(null)
  return <FormDialog title="Saldo awal" description="Uang kas yang ada saat mulai memakai aplikasi. Tidak ada catatan kas sebelum tanggal ini." submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    onSubmit={async data => { await request('/api/bukuwarga/cash/opening', 'POST', { amount, date: data.get('date'), method: data.get('method') }); toast.success('Saldo awal tercatat.'); onClose() }}>
    <Field label="Jumlah" htmlFor="opening-amount"><NumberInput id="opening-amount" prefix="Rp" required value={amount} onChange={setAmount} /></Field>
    <div className="grid grid-cols-2 gap-4">
      <Field label="Tanggal" htmlFor="opening-date"><Input id="opening-date" name="date" type="date" required max={today} defaultValue={today} /></Field>
      <Field label="Disimpan di" htmlFor="opening-method"><NativeSelect id="opening-method" name="method"><option value="tunai">Tunai</option><option value="transfer">Rekening</option></NativeSelect></Field>
    </div>
  </FormDialog>
}
