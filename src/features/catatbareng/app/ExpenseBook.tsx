/** @jsxImportSource react */
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useOutletContext } from 'react-router-dom'
import { Plus, RefreshCw, Wifi, WifiOff } from 'lucide-react'
import type { Category, Expense, ExpenseInput, ExpenseSnapshot } from '@/features/catatbareng/contract'
import { enqueueOfflineCreate, updateOfflineCreate, removeOfflineCreate, type PendingCreate } from '@/features/catatbareng/offline'
import { RequestError, useUnsaved, type Workspace } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import ExpenseForm from './ExpenseForm'
import { draftFrom, emptyDraft, inputFrom, money, periodRange, today, type Draft } from './form'
import { accountGuard, bookRequest, message, useBook, type Range } from './useBook'

export default function ExpenseRoute() {
  const { user } = useOutletContext<Workspace>()
  return <ExpenseBook key={user.id} user={user} />
}

function ExpenseBook({ user }: Pick<Workspace, 'user'>) {
  const location = useLocation()
  const view = location.pathname.endsWith('/categories') ? 'categories' : location.pathname.endsWith('/summary') ? 'summary' : 'expenses'
  const [range, setRange] = useState<Range | null>(null)
  const book = useBook(user, range)
  const data = book.cached?.data
  const timezone = data?.timezone ?? 'Asia/Jakarta'
  const [draft, setDraft] = useState(() => emptyDraft(today(timezone)))
  const [touched, setTouched] = useState(false)
  const [categoryDirty, setCategoryDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState<Expense | null>(null)
  const [pendingEdit, setPendingEdit] = useState<PendingCreate<ExpenseInput> | null>(null)
  const [editDraft, setEditDraft] = useState<Draft | null>(null)
  const [editError, setEditError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [editBusy, setEditBusy] = useState(false)
  useUnsaved(touched || editDraft !== null || categoryDirty, busy || editBusy)
  useEffect(() => { if (!touched) setDraft(emptyDraft(today(timezone))) }, [timezone])
  const mutationDisabled = !book.online || book.expired
  const categories = data?.categories ?? []
  const effectiveRange = range ?? book.cached?.range ?? periodRange(today(timezone), 'month')
  const wrongRange = !!book.cached && (effectiveRange.start !== book.cached.range.start || effectiveRange.end !== book.cached.range.end)

  async function create(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      const input = inputFrom(draft)
      try { await accountGuard(user, book.online) }
      catch (failure) {
        if (!(failure instanceof TypeError)) throw failure
        await accountGuard(user, false)
      }
      await enqueueOfflineCreate<ExpenseInput>(user.id, input)
      setDraft(emptyDraft(today(timezone))); setTouched(false)
      setNotice('Tersimpan di perangkat. Lihat antrean untuk status pengiriman; total hanya menghitung data yang sudah diterima server.')
      await book.readLocal()
      if (book.online) await book.sync()
    } catch (failure) { setError(message(failure)) }
    finally { setBusy(false) }
  }

  function openEdit(expense: Expense) {
    setEditing(expense); setPendingEdit(null); setEditDraft(draftFrom(expense)); setEditError(''); setConflict(false)
  }
  function openPending(item: PendingCreate<ExpenseInput>) {
    setEditing(null); setPendingEdit(item); setEditDraft(draftFrom(item.input)); setEditError(''); setConflict(false)
  }
  function closeEditor() {
    if (editBusy || (editDraft && !window.confirm('Tutup formulir? Perubahan yang belum disimpan akan diabaikan.'))) return
    setEditing(null); setPendingEdit(null); setEditDraft(null)
  }
  async function saveEdit(event: FormEvent) {
    event.preventDefault()
    if (!editDraft || editBusy) return
    setEditBusy(true); setEditError(''); setConflict(false)
    try {
      const input = inputFrom(editDraft)
      await accountGuard(user, book.online)
      if (pendingEdit) {
        await updateOfflineCreate(user.id, pendingEdit.operationId, input)
        await book.readLocal()
      } else if (editing) {
        if (mutationDisabled) throw new Error('Sunting pengeluaran hanya tersedia saat online dengan sesi aktif.')
        await bookRequest(user.id, `/api/expenses/${editing.id}`, 'PUT', { ...input, version: editing.version, accountId: user.id })
        await book.refresh()
      }
      setEditDraft(null); setEditing(null); setPendingEdit(null)
      setNotice(pendingEdit ? 'Koreksi antrean tersimpan. Tekan Sinkronkan untuk mengirim ulang.' : 'Pengeluaran berhasil diperbarui.')
    } catch (failure) {
      setEditError(message(failure))
      if (failure instanceof RequestError && failure.status === 409) { setConflict(true); void book.refresh() }
    } finally { setEditBusy(false) }
  }
  async function loadLatest() {
    if (!editing || !window.confirm('Ganti formulir dengan versi terbaru? Perubahan di formulir ini akan diabaikan.')) return
    setEditBusy(true)
    try {
      await accountGuard(user, true)
      const latest = await bookRequest<Expense>(user.id, `/api/expenses/${editing.id}?accountId=${user.id}`)
      setEditing(latest); setEditDraft(draftFrom(latest)); setConflict(false); setEditError('')
      await book.refresh()
    } catch (failure) { setEditError(message(failure)) }
    finally { setEditBusy(false) }
  }
  async function deleteExpense(expense: Expense) {
    if (mutationDisabled || busy || !window.confirm(`Hapus permanen pengeluaran ${money(expense.amount)} pada ${expense.date}? Tindakan ini tidak dapat dibatalkan.`)) return
    setBusy(true); setError(''); setNotice('')
    try {
      await accountGuard(user, true)
      await bookRequest(user.id, `/api/expenses/${expense.id}`, 'DELETE', { version: expense.version, accountId: user.id })
      setNotice('Pengeluaran telah dihapus permanen.'); await book.refresh()
    } catch (failure) {
      setError(failure instanceof RequestError && failure.status === 409 ? 'Pengeluaran sudah diubah anggota lain. Tidak ada data yang dihapus. Daftar dimuat ulang; periksa versi terbaru sebelum mencoba lagi.' : message(failure))
      if (failure instanceof RequestError && failure.status === 409) await book.refresh()
    } finally { setBusy(false) }
  }
  async function discard(item: PendingCreate<ExpenseInput>) {
    if (!window.confirm(`Buang entri tertunda ${money(item.input.amount)} dari perangkat ini?`)) return
    setError('')
    try { await accountGuard(user, false); await removeOfflineCreate(user.id, item.operationId); await book.readLocal() }
    catch (failure) { setError(message(failure)) }
  }

  return <div data-slot="expense-book" className="mx-auto w-full max-w-5xl flex flex-col gap-6">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground">BUKU PENGELUARAN BERSAMA</p><h1 className="text-3xl font-semibold tracking-tight">{view === 'summary' ? 'Ringkasan pengeluaran' : view === 'categories' ? 'Kategori pengeluaran' : 'Catat bareng, lebih tenang.'}</h1><p className="mt-2 text-sm text-muted-foreground">Semua anggota memakai buku yang sama. Zona waktu: {timezone}.</p></div>
      <Button className="min-h-11" variant="outline" onClick={() => { void book.refresh() }} disabled={!book.online || book.loading}><RefreshCw className={book.loading ? 'animate-spin' : ''} />Muat ulang</Button>
    </header>
    <div data-slot="connection-status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm" role="status" aria-live="polite"><span className="flex items-center gap-2">{book.online ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}{book.online ? book.connection : 'Offline — data terakhir di perangkat'}</span><span className="text-muted-foreground">{book.pending.length} entri tertunda</span></div>
    <nav data-slot="expense-navigation" aria-label="Tampilan buku" className="flex flex-wrap gap-2">{[['expenses', '/app', 'Pengeluaran'], ['summary', '/app/summary', 'Ringkasan'], ['categories', '/app/categories', 'Kategori']].map(([key, path, label]) => <Button className="min-h-11" key={key} variant={view === key ? 'default' : 'outline'} asChild><Link to={path} aria-current={view === key ? 'page' : undefined}>{label}</Link></Button>)}</nav>
    {(error || book.error) && <Alert variant="destructive"><AlertDescription>{error || book.error}</AlertDescription></Alert>}
    {notice && <Alert role="status"><AlertDescription>{notice}</AlertDescription></Alert>}
    {book.expired && <Alert variant="destructive"><AlertDescription>Sesi harus diperbarui. Antrean tetap disimpan untuk akun ini, bukan akun lain.<a className="font-medium underline" href={`/login?next=${encodeURIComponent(location.pathname)}`}>Masuk kembali sebagai {user.username}</a></AlertDescription></Alert>}
    {!book.online && <p className="text-sm text-muted-foreground">Anda dapat menambah pengeluaran. Sunting, hapus, dan perubahan kategori dinonaktifkan sampai online. Data server mungkin telah berubah.</p>}
    {view === 'expenses' && <Card><CardHeader><CardTitle className="flex items-center gap-2"><Plus className="size-5" />Catat pengeluaran</CardTitle></CardHeader><CardContent><ExpenseForm draft={draft} setDraft={(next) => { setDraft(next); setTouched(true) }} categories={categories} busy={busy} submit={create} label={book.online ? 'Simpan pengeluaran' : 'Simpan ke antrean offline'} disabled={book.expired} /></CardContent></Card>}
    {book.pending.length > 0 && <section data-slot="pending-expenses" aria-labelledby="pending-title" className="flex flex-col gap-3"><div className="flex flex-wrap items-center justify-between gap-3"><h2 id="pending-title" className="text-lg font-semibold">Menunggu dikirim ({book.pending.length})</h2><Button className="min-h-11" variant="outline" disabled={!book.online || book.syncing || book.expired} onClick={() => { void book.sync() }}>{book.syncing ? 'Mengirim…' : 'Sinkronkan'}</Button></div><p className="text-sm text-muted-foreground">Entri ini belum masuk total server. Setiap entri dikirim terpisah; kegagalan satu entri tidak menghapus yang lain.</p>
      <ul className="divide-y rounded-lg border">{book.pending.map((item) => {
        const uncertain = item.mayHaveReachedServer
        return <li data-slot="pending-expense" key={item.operationId} className="flex flex-col gap-3 p-4"><div className="flex flex-wrap justify-between gap-2"><div><p className="font-semibold tabular-nums">{money(item.input.amount)} <span className="text-xs font-normal text-muted-foreground">· {item.input.date}</span></p><p className="mt-1 break-words text-sm">{item.input.note || 'Tanpa catatan'}</p><Allocation input={item.input} categories={categories} /></div><span className="text-xs text-muted-foreground">{item.error ? 'Perlu perhatian' : 'Tertunda'}</span></div>{item.error && <p className="text-sm text-destructive" role="alert">{item.error.message}</p>}{uncertain && <p className="text-xs text-muted-foreground">Status penerimaan belum pasti. Hubungkan kembali dan sinkronkan dengan akun yang sama sebelum mengoreksi atau membuang agar tidak menggandakan entri.</p>}<div className="flex flex-wrap gap-2"><Button className="min-h-11" size="sm" variant="outline" disabled={uncertain || book.syncing} onClick={() => openPending(item)}>Koreksi</Button><Button className="min-h-11" size="sm" variant="ghost" disabled={uncertain || book.syncing} onClick={() => { void discard(item) }}>Buang dari perangkat</Button></div></li>
      })}</ul></section>}
    {view !== 'categories' && <>
      <RangeFilter range={effectiveRange} timezone={timezone} onChange={setRange} />
      {wrongRange && <Alert role="status"><AlertDescription>Rentang pilihan belum termuat. Yang ditampilkan adalah salinan {book.cached?.range.start} s.d. {book.cached?.range.end}, bukan total rentang pilihan.</AlertDescription></Alert>}
      {book.loading && !data && <p role="status">Memuat buku pengeluaran…</p>}
      {!book.loading && !data && <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">Belum ada salinan lokal. Hubungkan perangkat ke internet untuk memuat buku ini.</p>}
      {data && (view === 'summary' ? <Summary data={data} range={book.cached!.range} /> : <section data-slot="expense-list" aria-labelledby="expense-list-title" className="flex flex-col gap-4"><div className="flex flex-wrap items-baseline justify-between gap-2"><h2 id="expense-list-title" className="text-lg font-semibold">Pengeluaran tercatat</h2><p className="text-lg font-semibold tabular-nums">{money(data.summary.total)}</p></div><p className="text-xs text-muted-foreground">{book.cached?.range.start} s.d. {book.cached?.range.end} · {data.expenses.length} pengeluaran</p>{data.expenses.length === 0 ? <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">Belum ada pengeluaran pada rentang ini.</p> : <ul className="divide-y rounded-lg border">{data.expenses.map((expense) => <li key={expense.id} className="p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><p className="font-semibold tabular-nums">{money(expense.amount)}</p><p className="mt-1 break-words text-sm">{expense.note || 'Tanpa catatan'}</p><p className="mt-1 text-xs text-muted-foreground">{expense.date} · dicatat {expense.createdByName} · v{expense.version}</p><Allocation input={expense} categories={categories} /></div><div className="flex gap-1"><Button className="min-h-11" size="sm" variant="outline" disabled={mutationDisabled || busy} onClick={() => openEdit(expense)}>Sunting</Button><Button className="min-h-11" size="sm" variant="ghost" disabled={mutationDisabled || busy} onClick={() => { void deleteExpense(expense) }}>Hapus</Button></div></div></li>)}</ul>}</section>)}
    </>}
    {view === 'categories' && <Categories categories={categories} user={user} disabled={mutationDisabled} refresh={book.refresh} onDirty={setCategoryDirty} />}
    <Dialog open={editDraft !== null} onOpenChange={(open) => { if (!open) closeEditor() }}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>{pendingEdit ? 'Koreksi entri tertunda' : 'Sunting pengeluaran'}</DialogTitle><DialogDescription>{pendingEdit ? 'Perubahan disimpan di perangkat ini. Kirim kembali setelah koreksi.' : `Versi ${editing?.version}. Jika anggota lain mengubahnya, simpan akan ditolak dan draf Anda tetap di sini.`}</DialogDescription></DialogHeader>{editError && <Alert variant="destructive"><AlertDescription>{editError}{conflict && <><span>Draf Anda belum diganti. Muat versi terbaru lalu terapkan kembali perubahan yang diperlukan.</span><Button className="min-h-11" type="button" size="sm" variant="outline" disabled={!book.online || editBusy} onClick={() => { void loadLatest() }}>Muat versi terbaru</Button></>}</AlertDescription></Alert>}{editDraft && <ExpenseForm draft={editDraft} setDraft={setEditDraft} categories={categories} busy={editBusy} submit={saveEdit} label={pendingEdit ? 'Simpan koreksi' : 'Simpan perubahan'} disabled={!pendingEdit && mutationDisabled} />}</DialogContent></Dialog>
  </div>
}

function Allocation({ input, categories }: { input: ExpenseInput; categories: Category[] }) {
  const allocations = input.splits.length ? input.splits : [{ categoryId: input.categoryId, amount: input.amount }]
  return <div data-slot="expense-allocations" className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">{allocations.map((split, index) => { const category = categories.find((item) => item.id === split.categoryId); return <span key={index} className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-full bg-muted-foreground" style={category ? { backgroundColor: category.color } : undefined} />{category?.name ?? 'Tanpa kategori'}{input.splits.length > 0 ? ` · ${money(split.amount)}` : ''}</span> })}</div>
}

function RangeFilter({ range, timezone, onChange }: { range: Range; timezone: string; onChange: (range: Range) => void }) {
  const [draftRange, setDraftRange] = useState(range)
  const [error, setError] = useState('')
  useEffect(() => { setDraftRange(range) }, [range.start, range.end])
  return <section data-slot="expense-range" className="flex flex-col gap-3 rounded-lg border p-4" aria-label="Rentang tanggal"><div className="flex flex-wrap gap-2">{(['day', 'week', 'month'] as const).map((period, index) => <Button className="min-h-11" key={period} type="button" size="sm" variant="outline" onClick={() => { const next = periodRange(today(timezone), period); setDraftRange(next); setError(''); onChange(next) }}>{['Hari ini', 'Minggu ini', 'Bulan ini'][index]}</Button>)}</div><form className="flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); if (draftRange.start > draftRange.end) { setError('Tanggal awal tidak boleh melewati tanggal akhir.'); return } setError(''); onChange(draftRange) }}><div className="min-w-0 flex-1 flex flex-col gap-1"><Label htmlFor="range-start">Dari tanggal</Label><Input className="min-h-11" id="range-start" type="date" required value={draftRange.start} onChange={(event) => setDraftRange({ ...draftRange, start: event.target.value })} /></div><div className="min-w-0 flex-1 flex flex-col gap-1"><Label htmlFor="range-end">Sampai tanggal</Label><Input className="min-h-11" id="range-end" type="date" required value={draftRange.end} onChange={(event) => setDraftRange({ ...draftRange, end: event.target.value })} /></div><Button className="min-h-11" variant="secondary" type="submit">Terapkan</Button></form><p className="text-xs text-muted-foreground">Kedua tanggal termasuk perhitungan. Minggu dimulai Senin.</p>{error && <p className="text-sm text-destructive" role="alert">{error}</p>}</section>
}

function Summary({ data, range }: { data: ExpenseSnapshot; range: Range }) {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily')
  const rows = period === 'daily' ? data.summary.daily.map((row) => ({ label: row.date, total: row.total })) : period === 'weekly' ? data.summary.weekly.map((row) => ({ label: `Mulai ${row.start}`, total: row.total })) : data.summary.monthly.map((row) => ({ label: row.month, total: row.total }))
  return <section data-slot="expense-summary" className="flex flex-col gap-6" aria-label="Ringkasan"><Card><CardHeader><CardTitle>Total pengeluaran</CardTitle></CardHeader><CardContent><p className="break-words text-3xl font-semibold tabular-nums">{money(data.summary.total)}</p><p className="mt-2 text-sm text-muted-foreground">{range.start} s.d. {range.end} · tidak termasuk entri tertunda</p></CardContent></Card><div className="grid items-start gap-6 md:grid-cols-2"><section className="flex flex-col gap-3"><h2 className="text-lg font-semibold">Per kategori</h2><p className="text-xs text-muted-foreground">Pembagian dihitung sesuai alokasi; setiap rupiah hanya dihitung sekali.</p><dl className="divide-y rounded-lg border">{data.summary.categories.map((category) => <div key={category.categoryId ?? 'none'} className="flex flex-wrap justify-between gap-2 p-4"><dt className="flex items-center gap-2"><span aria-hidden="true" className="size-2 rounded-full bg-muted-foreground" style={category.color ? { backgroundColor: category.color } : undefined} />{category.name}</dt><dd className="font-medium tabular-nums">{money(category.total)}</dd></div>)}</dl>{data.summary.categories.length === 0 && <p className="text-sm text-muted-foreground">Belum ada alokasi pada rentang ini.</p>}</section><section className="flex flex-col gap-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Per periode</h2><label className="text-sm"><span className="sr-only">Kelompok periode</span><select data-slot="summary-period" className="min-h-11 rounded-md border bg-background px-2" value={period} onChange={(event) => setPeriod(event.target.value as typeof period)}><option value="daily">Harian</option><option value="weekly">Mingguan</option><option value="monthly">Bulanan</option></select></label></div><dl className="divide-y rounded-lg border">{rows.map((row) => <div key={row.label} className="flex flex-wrap justify-between gap-2 p-4"><dt className="text-sm">{row.label}</dt><dd className="font-medium tabular-nums">{money(row.total)}</dd></div>)}</dl>{rows.length === 0 && <p className="text-sm text-muted-foreground">Belum ada pengeluaran pada rentang ini.</p>}</section></div></section>
}

function Categories({ categories, user, disabled, refresh, onDirty }: { categories: Category[]; user: Workspace['user']; disabled: boolean; refresh: () => Promise<void>; onDirty: (dirty: boolean) => void }) {
  const [editing, setEditing] = useState<Category | null>(null)
  const [name, setName] = useState('')
  const [color, setColor] = useState('#527D69')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [conflict, setConflict] = useState(false)
  useEffect(() => { onDirty(name !== (editing?.name ?? '') || color !== (editing?.color ?? '#527D69') || busy) }, [name, color, editing, busy, onDirty])
  useEffect(() => () => onDirty(false), [onDirty])
  function select(category: Category | null) { setEditing(category); setName(category?.name ?? ''); setColor(category?.color ?? '#527D69'); setError(''); setConflict(false) }
  async function mutate(category?: Category) {
    if (disabled || busy) return
    if (category && !window.confirm(`${category.archived ? 'Aktifkan kembali' : 'Arsipkan'} kategori “${category.name}”? Riwayat pengeluaran tetap tersimpan.`)) return
    setBusy(true); setError(''); setNotice(''); setConflict(false)
    try {
      await accountGuard(user, true)
      if (category) await bookRequest(user.id, `/api/categories/${category.id}`, 'PUT', { name: category.name, color: category.color, archived: !category.archived, version: category.version, accountId: user.id })
      else {
        const input = { name: name.trim(), color, accountId: user.id }
        if (!input.name || input.name.length > 80) throw new Error('Nama kategori harus berisi 1–80 karakter.')
        await bookRequest(user.id, editing ? `/api/categories/${editing.id}` : '/api/categories', editing ? 'PUT' : 'POST', editing ? { ...input, archived: editing.archived, version: editing.version } : input)
        select(null)
      }
      setNotice('Kategori berhasil disimpan.'); await refresh()
    } catch (failure) {
      setError(message(failure))
      if (failure instanceof RequestError && failure.status === 409) { setConflict(true); await refresh() }
    } finally { setBusy(false) }
  }
  return <section data-slot="category-management" className="flex flex-col gap-6"><p className="text-sm text-muted-foreground">Kategori diarsipkan, bukan dihapus. Nama dan warna tetap tersedia di riwayat. Entri yang sudah dibuat offline tetap dapat dikirim.</p>{error && <Alert variant="destructive"><AlertDescription>{error}{conflict && <><p>Data telah diubah anggota lain. Draf belum diganti.</p><Button className="min-h-11" variant="outline" size="sm" disabled={busy || disabled} onClick={() => { const latest = categories.find((category) => category.id === editing?.id); if (latest) select(latest); else { setError('Daftar sudah dimuat ulang. Pilih lagi kategori yang ingin diubah.'); setConflict(false) } }}>Muat versi terbaru</Button></>}</AlertDescription></Alert>}{notice && <p role="status" className="text-sm">{notice}</p>}<Card><CardHeader><CardTitle>{editing ? 'Sunting kategori' : 'Kategori baru'}</CardTitle></CardHeader><CardContent><form onSubmit={(event) => { event.preventDefault(); void mutate() }}><fieldset disabled={disabled || busy} className="flex flex-wrap items-end gap-3"><div className="min-w-40 flex-1 flex flex-col gap-2"><Label htmlFor="category-name">Nama kategori</Label><Input className="min-h-11" id="category-name" value={name} required maxLength={80} onChange={(event) => setName(event.target.value)} /></div><div className="flex flex-col gap-2"><Label htmlFor="category-color">Warna</Label><Input id="category-color" type="color" className="min-h-11 w-16 p-1" value={color} onChange={(event) => setColor(event.target.value)} /></div><Button className="min-h-11" type="submit">{busy ? 'Menyimpan…' : editing ? 'Simpan perubahan' : 'Tambah kategori'}</Button>{editing && <Button className="min-h-11" type="button" variant="ghost" onClick={() => select(null)}>Batal</Button>}</fieldset></form></CardContent></Card><ul className="divide-y rounded-lg border">{categories.map((category) => <li key={category.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div className="flex min-w-0 items-center gap-3"><span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: category.color }} aria-hidden="true" /><span className="break-words font-medium">{category.name}</span>{category.archived && <span className="text-xs text-muted-foreground">Diarsipkan</span>}</div><div className="flex gap-1"><Button className="min-h-11" size="sm" variant="outline" disabled={disabled || busy} onClick={() => select(category)}>Sunting</Button><Button className="min-h-11" size="sm" variant="ghost" disabled={disabled || busy} onClick={() => { void mutate(category) }}>{category.archived ? 'Aktifkan' : 'Arsipkan'}</Button></div></li>)}</ul>{categories.length === 0 && <p className="text-sm text-muted-foreground">Belum ada kategori. Pengeluaran tetap dapat dicatat tanpa kategori.</p>}</section>
}
