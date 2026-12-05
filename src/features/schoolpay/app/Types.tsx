/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { CheckCircle2, Copy, FilePlus2, KeyRound, Pencil, Plus, Receipt, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RowActions } from '@/ui/RowActions'
import { NumberInput } from '@/ui/NumberInput'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import type { ListPage } from '@/features/list/contract'
import { MONTH_NAMES, rupiah, SCHOOL_MONTHS, type AcademicYear, type GeneratePreview, type GradeTariff, type PaymentType, type SchoolClass, type TariffChangePreview, type TypeKind } from '../contract'
import { Field } from './fields'
import { Money } from './labels'
import { useMe } from './me'

const TYPES = '/api/schoolpay/types'
const GRADES = Array.from({ length: 12 }, (_, index) => index + 1)

function TypeDialog({ yearId, type, onClose }: { yearId: number; type?: PaymentType; onClose: () => void }) {
  const [kind, setKind] = useState<TypeKind>(type?.kind ?? 'monthly')
  const [amount, setAmount] = useState<number | null>(type?.amount ?? null)
  const [active, setActive] = useState(type?.active ?? true)
  const [grades, setGrades] = useState<{ grade: number; amount: number | null }[]>(type?.grades ?? [])
  const free = GRADES.filter(grade => !grades.some(g => g.grade === grade))
  return (
    <FormDialog title={type ? `Ubah ${type.name}` : 'Jenis pembayaran baru'} description="Tarif di sini dipakai untuk tagihan yang dibuat sesudahnya; tagihan yang sudah ada diubah lewat Ubah tarif."
      submit={type ? 'Simpan' : 'Buat'} busyLabel="Menyimpan…" canSubmit={amount !== null && grades.every(g => g.amount !== null)} onClose={onClose}
      onSubmit={async (data) => {
        const body = { name: data.get('name'), kind, amount, sort: Number(data.get('sort') || 0), active, grades: grades as GradeTariff[] }
        if (type) await request(`${TYPES}/${type.id}`, 'PUT', body); else await request(`${TYPES}?tahun=${yearId}`, 'POST', body)
        toast.success(type ? 'Jenis pembayaran disimpan.' : 'Jenis pembayaran dibuat.')
        onClose()
      }}>
      <Field label="Nama" htmlFor="type-name" hint="Misalnya SPP, Uang Gedung, Kegiatan."><Input id="type-name" name="name" required maxLength={100} defaultValue={type?.name} autoComplete="off" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Jenis" htmlFor="type-kind">
          <Select value={kind} onValueChange={value => setKind(value as TypeKind)} disabled={(type?.invoices ?? 0) > 0}>
            <SelectTrigger id="type-kind" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="monthly">Bulanan (12 bulan)</SelectItem><SelectItem value="once">Sekali bayar</SelectItem></SelectContent>
          </Select>
        </Field>
        <Field label="Urutan" htmlFor="type-sort"><Input id="type-sort" name="sort" type="number" min={0} max={999} defaultValue={type?.sort ?? 1} /></Field>
      </div>
      <Field label={kind === 'monthly' ? 'Tarif per bulan' : 'Tarif'} htmlFor="type-amount"><NumberInput id="type-amount" prefix="Rp" value={amount} onChange={setAmount} min={0} /></Field>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label>Tarif per tingkat</Label>
          <Select value="" onValueChange={value => setGrades(current => [...current, { grade: Number(value), amount }].sort((a, b) => a.grade - b.grade))} disabled={free.length === 0}>
            <SelectTrigger className="h-8 w-40" aria-label="Tambah tarif tingkat"><SelectValue placeholder="Tambah tingkat" /></SelectTrigger>
            <SelectContent>{free.map(grade => <SelectItem key={grade} value={String(grade)}>Tingkat {grade}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {grades.length === 0 ? <p className="text-xs text-muted-foreground">Semua tingkat memakai tarif di atas.</p> : grades.map((row, index) => (
          <div key={row.grade} className="flex items-center gap-2">
            <span className="w-20 text-sm">Tingkat {row.grade}</span>
            <NumberInput className="flex-1" prefix="Rp" value={row.amount} min={0} aria-label={`Tarif tingkat ${row.grade}`} onChange={value => setGrades(current => current.map((g, i) => i === index ? { ...g, amount: value } : g))} />
            <Button type="button" variant="ghost" size="icon" aria-label={`Hapus tarif tingkat ${row.grade}`} onClick={() => setGrades(current => current.filter((_, i) => i !== index))}><X /></Button>
          </div>
        ))}
      </div>
      {type && <label className="flex items-center gap-3 text-sm"><Switch checked={active} onCheckedChange={setActive} />Aktif <span className="text-muted-foreground">(jenis nonaktif tidak bisa dibuatkan tagihan baru)</span></label>}
    </FormDialog>
  )
}

function GenerateDialog({ type, yearId, onClose }: { type: PaymentType; yearId: number; onClose: () => void }) {
  const classes = useQuery<{ items: SchoolClass[] }>({ queryKey: [`/api/schoolpay/classes?tahun=${yearId}`] })
  const [scope, setScope] = useState<'all' | 'class' | 'grade'>('all')
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [override, setOverride] = useState(false)
  const [amount, setAmount] = useState<number | null>(type.amount)
  const [preview, setPreview] = useState<GeneratePreview | null>(null)
  const [busy, setBusy] = useState(false)
  const grades = [...new Set((classes.data?.items ?? []).map(c => c.grade))].sort((a, b) => a - b)
  const body = { typeId: type.id, ...(scope === 'class' ? { classIds: [...picked] } : scope === 'grade' ? { grades: [...picked] } : {}), amount: override ? amount : null }
  const ready = (scope === 'all' || picked.size > 0) && (!override || amount !== null)
  const reset = () => setPreview(null)
  const toggle = (id: number) => { reset(); setPicked(current => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next }) }

  async function run(path: string) {
    setBusy(true)
    try {
      const result = await request<GeneratePreview>(path, 'POST', body)
      if (path.endsWith('preview')) setPreview(result)
      else { toast.success(`${result.create} tagihan ${type.name} dibuat${result.skipped ? `, ${result.skipped} siswa dilewati karena sudah punya` : ''}.`); onClose() }
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal.') }
    finally { setBusy(false) }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Buat tagihan {type.name}</DialogTitle>
          <DialogDescription>{type.kind === 'monthly' ? 'Setiap siswa mendapat 12 baris, Juli sampai Juni.' : 'Setiap siswa mendapat satu baris.'} Siswa yang sudah punya tagihan jenis ini dilewati. Hanya siswa aktif yang punya kelas di tahun ajaran ini.</DialogDescription>
        </DialogHeader>
        <Tabs value={scope} onValueChange={value => { setScope(value as typeof scope); setPicked(new Set()); reset() }}>
          <TabsList className="w-full"><TabsTrigger value="all">Semua siswa</TabsTrigger><TabsTrigger value="class">Per kelas</TabsTrigger><TabsTrigger value="grade">Per tingkat</TabsTrigger></TabsList>
        </Tabs>
        {scope !== 'all' && (
          <div className="flex max-h-40 flex-wrap gap-2 overflow-auto">
            {(scope === 'class' ? (classes.data?.items ?? []).map(c => ({ id: c.id, label: c.name })) : grades.map(g => ({ id: g, label: `Tingkat ${g}` }))).map(option => (
              <label key={option.id} className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm"><Checkbox checked={picked.has(option.id)} onCheckedChange={() => toggle(option.id)} />{option.label}</label>
            ))}
          </div>
        )}
        <label className="flex items-center gap-3 text-sm"><Switch checked={override} onCheckedChange={value => { setOverride(value); reset() }} />Satu tarif untuk semua siswa</label>
        {override && <NumberInput prefix="Rp" value={amount} onChange={value => { setAmount(value); reset() }} min={0} aria-label="Tarif untuk semua" />}
        {preview && (
          <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm" aria-live="polite">
            {preview.groups.length === 0 ? <p>Tidak ada siswa yang perlu dibuatkan tagihan.</p> : preview.groups.map(group => <div key={group.label} className="flex justify-between"><span>{group.label}: {group.count} siswa</span><Money value={group.amount} /></div>)}
            <p className="text-muted-foreground">{preview.create} tagihan akan dibuat{preview.skipped ? `, ${preview.skipped} siswa dilewati` : ''}.</p>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Batal</Button>
          {preview && preview.create > 0
            ? <Button onClick={() => void run('/api/schoolpay/invoices/generate')} disabled={busy}>{busy ? 'Membuat…' : `Buat ${preview.create} tagihan`}</Button>
            : <Button onClick={() => void run('/api/schoolpay/invoices/generate/preview')} disabled={busy || !ready}>Pratinjau</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type TypeInvoice = { id: number; studentName: string; nis: string; className: string | null; cancelled: boolean; tariff: number; paid: number }

function TariffDialog({ type, onClose }: { type: PaymentType; onClose: () => void }) {
  const [months, setMonths] = useState<Set<number>>(new Set(SCHOOL_MONTHS))
  const [tariff, setTariff] = useState<number | null>(type.amount)
  const [scope, setScope] = useState<'all' | 'some'>('all')
  const [search, setSearch] = useState('')
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [preview, setPreview] = useState<TariffChangePreview | null>(null)
  const [busy, setBusy] = useState(false)
  const invoices = useQuery<ListPage<TypeInvoice>>({ queryKey: [`${TYPES}/${type.id}/invoices?size=100&q=${encodeURIComponent(search)}`], enabled: scope === 'some' })
  const body = { typeId: type.id, tariff, months: type.kind === 'monthly' ? [...months] : null, invoiceIds: scope === 'some' ? [...picked] : null }
  const ready = tariff !== null && (type.kind === 'once' || months.size > 0) && (scope === 'all' || picked.size > 0)
  const flip = <T,>(set: Set<T>, value: T) => { const next = new Set(set); if (next.has(value)) next.delete(value); else next.add(value); return next }

  async function run(apply: boolean) {
    setBusy(true)
    try {
      const result = await request<TariffChangePreview>(`/api/schoolpay/invoices/tariff${apply ? '' : '/preview'}`, 'POST', body)
      if (!apply) setPreview(result)
      else { toast.success(`Tarif ${result.lines} baris di ${result.invoices} tagihan diubah.`); onClose() }
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal.') }
    finally { setBusy(false) }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Ubah tarif {type.name}</DialogTitle>
          <DialogDescription>Mengubah tarif tagihan yang sudah dibuat (tagihan batal tidak ikut). Bulan yang sudah dibayar lebih dari tarif baru menjadi lebih bayar; pratinjau menunjukkannya sebelum disimpan. Bulan beasiswa tetap memakai tarif beasiswa.</DialogDescription>
        </DialogHeader>
        <Field label="Tarif baru" htmlFor="tariff-new"><NumberInput id="tariff-new" prefix="Rp" value={tariff} onChange={value => { setTariff(value); setPreview(null) }} min={0} /></Field>
        {type.kind === 'monthly' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between"><Label>Bulan</Label><Button type="button" variant="link" size="sm" className="h-auto px-0" onClick={() => { setMonths(months.size === 12 ? new Set() : new Set(SCHOOL_MONTHS)); setPreview(null) }}>{months.size === 12 ? 'Kosongkan' : 'Semua bulan'}</Button></div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {SCHOOL_MONTHS.map(month => <label key={month} className="flex cursor-pointer items-center gap-1.5 text-sm"><Checkbox checked={months.has(month)} onCheckedChange={() => { setMonths(flip(months, month)); setPreview(null) }} />{MONTH_NAMES[month]!.slice(0, 3)}</label>)}
            </div>
          </div>
        )}
        <Tabs value={scope} onValueChange={value => { setScope(value as typeof scope); setPreview(null) }}>
          <TabsList className="w-full"><TabsTrigger value="all">Semua tagihan</TabsTrigger><TabsTrigger value="some">Pilih tagihan</TabsTrigger></TabsList>
        </Tabs>
        {scope === 'some' && (
          <div className="space-y-2">
            <Input placeholder="Cari nama atau NIS…" aria-label="Cari tagihan" value={search} onChange={e => setSearch(e.target.value)} />
            <ul className="max-h-48 divide-y overflow-auto rounded-md border">
              {(invoices.data?.items ?? []).filter(row => !row.cancelled).map(row => (
                <li key={row.id}><label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                  <Checkbox checked={picked.has(row.id)} onCheckedChange={() => { setPicked(flip(picked, row.id)); setPreview(null) }} />
                  <span className="min-w-0 flex-1 truncate">{row.studentName}</span><span className="text-xs text-muted-foreground">{row.className ?? '–'}</span>
                </label></li>
              ))}
              {invoices.data?.items.length === 0 && <li className="px-3 py-3 text-center text-sm text-muted-foreground">Tidak ada tagihan.</li>}
            </ul>
            <p className="text-xs text-muted-foreground">{picked.size} tagihan dipilih.</p>
          </div>
        )}
        {preview && (
          <div className="space-y-2 rounded-md border bg-muted/40 p-3 text-sm" aria-live="polite">
            <p>{preview.lines} baris di {preview.invoices} tagihan akan diubah menjadi {rupiah(tariff ?? 0)}.</p>
            {preview.overpaid.length > 0 && <>
              <p className="font-medium text-sky-800 dark:text-sky-300">{preview.overpaid.length} baris akan lebih bayar:</p>
              <ul className="max-h-32 space-y-1 overflow-auto text-xs">{preview.overpaid.map((line, index) => <li key={index} className="flex justify-between gap-2"><span>{line.studentName} · {line.label}</span><span>lebih {rupiah(line.over)}</span></li>)}</ul>
            </>}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Batal</Button>
          {preview && preview.lines > 0
            ? <Button onClick={() => void run(true)} disabled={busy}>{busy ? 'Menyimpan…' : 'Ubah tarif'}</Button>
            : <Button onClick={() => void run(false)} disabled={busy || !ready}>Pratinjau</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/**
 * "Salin dari tahun lalu": the previous year's types, each one chosen or not (all but those the year already has, by name,
 * are chosen to start with). The server checks the names again.
 */
type Draft = { amount: number | null; grades: { grade: number; amount: number | null }[] }

export function CopyDialog({ year, previous, current, onClose }: { year: AcademicYear; previous?: AcademicYear; current: PaymentType[]; onClose: () => void }) {
  const types = useQuery<{ items: PaymentType[] }>({ queryKey: [`${TYPES}?tahun=${previous?.id}`], enabled: !!previous })
  const rows = types.data?.items ?? []
  const names = new Set(current.map(type => type.name))
  const [picked, setPicked] = useState<Set<number> | null>(null)
  const chosen = picked ?? new Set(rows.filter(type => !names.has(type.name)).map(type => type.id))
  const allowed = rows.filter(type => !names.has(type.name)).map(type => type.id)
  const everyChosen = allowed.length > 0 && allowed.every(id => chosen.has(id))
  // New tariffs for the types whose "Ubah tarif" is open; the others keep last year's.
  const [tariffs, setTariffs] = useState<Record<number, Draft>>({})
  const edited = Object.entries(tariffs).map(([id, draft]) => ({ typeId: Number(id), ...draft })).filter(t => chosen.has(t.typeId))
  const complete = edited.every(t => t.amount !== null && t.grades.every(g => g.amount !== null))
  const edit = (type: PaymentType, on: boolean) => setTariffs(current => {
    const next = { ...current }
    if (on) next[type.id] = { amount: type.amount, grades: type.grades.map(g => ({ ...g })) }
    else delete next[type.id]
    return next
  })
  const change = (id: number, update: (draft: Draft) => Draft) => setTariffs(current => ({ ...current, [id]: update(current[id]!) }))

  function toggle(id: number, on: boolean) {
    const next = new Set(chosen)
    if (on) next.add(id)
    else next.delete(id)
    setPicked(next)
  }

  return (
    <FormDialog title={`Salin jenis ke ${year.name}`}
      description={previous ? `Jenis dari ${previous.name} yang dipilih disalin beserta tarifnya; tekan Ubah tarif bila tarif ${year.name} berbeda. Jenis yang namanya sudah ada di ${year.name} dilewati.` : `Tahun ajaran ${year.startYear - 1}/${year.startYear} belum ada, jadi tidak ada yang bisa disalin.`}
      submit={`Salin ${chosen.size} jenis`} busyLabel="Menyalin…" canSubmit={!!previous && chosen.size > 0 && complete} onClose={onClose}
      onSubmit={async () => {
        const result = await request<{ copied: number; skipped: number }>(`${TYPES}/copy?tahun=${year.id}`, 'POST', { typeIds: [...chosen], tariffs: edited })
        toast.success(`${result.copied} jenis disalin${result.skipped ? `, ${result.skipped} sudah ada` : ''}.`)
        onClose()
      }}>
      {previous && (
        <>
          {types.isLoading ? <Skeleton className="h-40 w-full" /> : rows.length === 0 ? <p className="text-sm text-muted-foreground">{previous.name} belum punya jenis pembayaran.</p> : (
            <>
              <div className="flex justify-end">
                <Button type="button" variant="ghost" size="sm" disabled={allowed.length === 0} onClick={() => setPicked(everyChosen ? new Set() : new Set(allowed))}>{everyChosen ? 'Hapus semua pilihan' : 'Pilih semua'}</Button>
              </div>
              <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
                {rows.map(type => {
                  const taken = names.has(type.name)
                  const id = `copy-type-${type.id}`
                  const draft = tariffs[type.id]
                  const on = !taken && chosen.has(type.id)
                  return (
                    <li key={type.id} className="space-y-3 p-3">
                      <div className="flex items-start gap-3">
                        <Checkbox id={id} className="mt-1" checked={on} disabled={taken} onCheckedChange={(value) => toggle(type.id, value === true)} />
                        <Label htmlFor={id} className="grid flex-1 cursor-pointer gap-0.5 font-normal">
                          <span className="text-sm font-medium">{type.name}</span>
                          <span className="text-xs text-muted-foreground">
                            {type.kind === 'monthly' ? `${rupiah(type.amount)} per bulan` : `${rupiah(type.amount)} sekali bayar`}
                            {type.grades.length > 0 ? ` · ${type.grades.map(g => `tingkat ${g.grade} ${rupiah(g.amount)}`).join(', ')}` : ''}
                            {taken ? ` · sudah ada di ${year.name}` : ''}
                          </span>
                        </Label>
                        {on && <Button type="button" variant="ghost" size="sm" aria-expanded={!!draft} onClick={() => edit(type, !draft)}>{draft ? 'Pakai tarif lama' : <><Pencil />Ubah tarif</>}</Button>}
                      </div>
                      {on && draft && (
                        <div className="space-y-2 pl-7">
                          <div className="flex items-center gap-2">
                            <span className="w-24 text-sm">{type.kind === 'monthly' ? 'Per bulan' : 'Tarif'}</span>
                            <NumberInput className="flex-1" prefix="Rp" min={0} value={draft.amount} aria-label={`Tarif baru ${type.name}`} onChange={value => change(type.id, d => ({ ...d, amount: value }))} />
                          </div>
                          {draft.grades.map((g, index) => (
                            <div key={g.grade} className="flex items-center gap-2">
                              <span className="w-24 text-sm">Tingkat {g.grade}</span>
                              <NumberInput className="flex-1" prefix="Rp" min={0} value={g.amount} aria-label={`Tarif baru ${type.name} tingkat ${g.grade}`} onChange={value => change(type.id, d => ({ ...d, grades: d.grades.map((x, i) => i === index ? { ...x, amount: value } : x) }))} />
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </>
      )}
    </FormDialog>
  )
}

/**
 * A year's payment types with their invoices and tariff changes, and the dialogs for them. Shown on Jenis pembayaran
 * and in a sheet on Persiapan (`withNew` adds a "Jenis baru" button, which the page has in its header instead).
 */
export function YearTypes({ yearId, yearName, withNew = false }: { yearId: number; yearName: string; withNew?: boolean }) {
  const types = useQuery<{ items: PaymentType[] }>({ queryKey: [`${TYPES}?tahun=${yearId}`], enabled: yearId > 0 })
  const [dialog, setDialog] = useState<{ edit?: PaymentType; create?: true; generate?: PaymentType; tariff?: PaymentType } | null>(null)
  const [removing, setRemoving] = useState<PaymentType | null>(null)
  const items = types.data?.items ?? []
  return (
    <div className="space-y-3">
      {withNew && <div className="flex justify-end"><Button variant="outline" size="sm" onClick={() => setDialog({ create: true })}><Plus />Jenis baru</Button></div>}
      {types.isLoading ? <Skeleton className="h-32 w-full" /> : items.length === 0 ? (
        <EmptyState icon={Receipt} title={`Belum ada jenis pembayaran ${yearName}`} description="Buat jenis baru, atau salin dari tahun ajaran sebelumnya." />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader><TableRow><TableHead>Nama</TableHead><TableHead className="hidden sm:table-cell">Jenis</TableHead><TableHead className="text-right">Tarif</TableHead><TableHead className="hidden text-right md:table-cell">Tagihan</TableHead><TableHead className="w-0" /></TableRow></TableHeader>
            <TableBody>
              {items.map(type => (
                <TableRow key={type.id}>
                  <TableCell><div className="font-medium">{type.name}{!type.active && <Badge variant="secondary" className="ml-2">Nonaktif</Badge>}</div>
                    {type.grades.length > 0 && <div className="text-xs text-muted-foreground">{type.grades.map(g => `Tingkat ${g.grade}: ${rupiah(g.amount)}`).join(' · ')}</div>}</TableCell>
                  <TableCell className="hidden sm:table-cell">{type.kind === 'monthly' ? 'Bulanan' : 'Sekali bayar'}</TableCell>
                  <TableCell className="text-right"><Money value={type.amount} />{type.kind === 'monthly' && <span className="text-xs text-muted-foreground">/bln</span>}</TableCell>
                  <TableCell className="hidden text-right md:table-cell">{type.invoices}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    {!type.active ? null : type.uninvoiced > 0
                      ? <Button variant="outline" size="sm" onClick={() => setDialog({ generate: type })}><FilePlus2 />Buat {type.uninvoiced} tagihan</Button>
                      : <span className="inline-flex items-center gap-1 px-2 text-sm text-muted-foreground"><CheckCircle2 className="size-4 text-emerald-600" aria-hidden />Semua sudah ditagih</span>}
                    <RowActions label={`Aksi untuk ${type.name}`} actions={[
                      { label: 'Ubah tarif tagihan', icon: SlidersHorizontal, onSelect: () => setDialog({ tariff: type }), hidden: type.invoices === 0 },
                      { label: 'Ubah jenis', icon: Pencil, onSelect: () => setDialog({ edit: type }) },
                    ]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setRemoving(type), hidden: type.invoices > 0 }]} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {dialog?.create && <TypeDialog yearId={yearId} onClose={() => setDialog(null)} />}
      {dialog?.edit && <TypeDialog yearId={yearId} type={dialog.edit} onClose={() => setDialog(null)} />}
      {dialog?.generate && <GenerateDialog type={dialog.generate} yearId={yearId} onClose={() => setDialog(null)} />}
      {dialog?.tariff && <TariffDialog type={dialog.tariff} onClose={() => setDialog(null)} />}
      <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus" title={`Hapus ${removing?.name ?? ''}?`}
        description="Hanya jenis yang belum punya tagihan yang bisa dihapus." onConfirm={async () => { if (removing) { await request(`${TYPES}/${removing.id}`, 'DELETE'); toast.success('Dihapus.') } }} />
    </div>
  )
}

/** Jenis pembayaran: types per year, their invoices, tariff changes. Bendahara only. */
export default function Types() {
  const { me, loading } = useMe()
  const years = useQuery<{ items: AcademicYear[] }>({ queryKey: ['/api/schoolpay/years'], enabled: me?.role === 'bendahara' })
  const [params, setParams] = useSearchParams()
  const yearPick = params.get('tahun') ?? ''
  const setYearPick = (value: string) => setParams(current => { const next = new URLSearchParams(current); next.set('tahun', value); return next }, { replace: true })
  const yearId = Number(yearPick || years.data?.items.find(year => year.active)?.id || 0)
  const types = useQuery<{ items: PaymentType[] }>({ queryKey: [`${TYPES}?tahun=${yearId}`], enabled: yearId > 0 })
  const [dialog, setDialog] = useState<'create' | 'copy' | null>(null)

  if (loading) return <Skeleton className="h-40 w-full" />
  if (me?.role !== 'bendahara') return <EmptyState icon={KeyRound} title="Hanya untuk bendahara" description="Halaman ini mengatur jenis pembayaran dan tagihan siswa." />
  const year = years.data?.items.find(y => y.id === yearId)

  return (
    <div className="space-y-6">
      <PageHeader title="Jenis pembayaran" description="Jenis dan tarif per tahun ajaran, lalu tagihan untuk siswa."
        actions={yearId > 0 && <>
          <Button variant="outline" onClick={() => setDialog('copy')}><Copy />Salin dari tahun lalu</Button>
          <Button onClick={() => setDialog('create')}><Plus />Jenis baru</Button>
        </>} />
      <Select value={yearId ? String(yearId) : ''} onValueChange={setYearPick}>
        <SelectTrigger className="w-44" aria-label="Tahun ajaran"><SelectValue placeholder="Tahun ajaran" /></SelectTrigger>
        <SelectContent>{(years.data?.items ?? []).map(y => <SelectItem key={y.id} value={String(y.id)}>{y.name}{y.active ? ' (aktif)' : ''}</SelectItem>)}</SelectContent>
      </Select>
      {years.isLoading ? <Skeleton className="h-32 w-full" /> : yearId === 0 ? (
        <EmptyState icon={Receipt} title="Belum ada tahun ajaran" description="Buat tahun ajaran di Data sekolah dulu." />
      ) : <YearTypes yearId={yearId} yearName={year?.name ?? ''} />}
      {dialog === 'copy' && year && <CopyDialog year={year} previous={years.data?.items.find(y => y.startYear === year.startYear - 1)} current={types.data?.items ?? []} onClose={() => setDialog(null)} />}
      {dialog === 'create' && <TypeDialog yearId={yearId} onClose={() => setDialog(null)} />}
    </div>
  )
}
