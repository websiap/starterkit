/** @jsxImportSource react */
// /admin/voucher (SPEC 12): the voucher list with use and status, and a sheet to create, change, or delete one.
import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Plus, TicketPercent, Trash2 } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { rp } from '../product'
import { VOUCHER_KINDS, voucherRuns, voucherValue, type Voucher, type VoucherKind, type VoucherList } from '../voucher'

const API = '/api/admin/kios/voucher'
const SELECT = 'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs dark:bg-input/30'

/** The form's values as typed, so an empty field stays empty. */
type Form = {
  name: string; code: string; kind: VoucherKind; value: string; maxAmount: string; minTotal: string; quota: string
  startDay: string; endDay: string; some: boolean; productIds: number[]; shown: boolean
}
const EMPTY: Form = { name: '', code: '', kind: 'percent', value: '', maxAmount: '', minTotal: '', quota: '', startDay: '', endDay: '', some: false, productIds: [], shown: true }
const formOf = (v: Voucher): Form => ({
  name: v.name, code: v.code, kind: v.kind, value: String(v.value), maxAmount: v.maxAmount ? String(v.maxAmount) : '', minTotal: v.minTotal ? String(v.minTotal) : '',
  quota: v.quota ? String(v.quota) : '', startDay: v.startDay ?? '', endDay: v.endDay ?? '', some: v.productIds.length > 0, productIds: v.productIds, shown: v.shown,
})
const digits = (s: string) => s.replace(/\D/g, '')

const dayFormat = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const day = (d: string) => dayFormat.format(new Date(`${d}T00:00:00Z`))

function status(v: Voucher, today: string): { label: string; variant: 'success' | 'secondary' | 'outline' | 'destructive' } {
  if (v.endDay !== null && today > v.endDay) return { label: 'Berakhir', variant: 'outline' }
  if (v.quota !== null && v.used >= v.quota) return { label: 'Habis', variant: 'destructive' }
  if (!voucherRuns(v, today)) return { label: 'Belum mulai', variant: 'secondary' }
  return { label: 'Aktif', variant: 'success' }
}

function period(v: Voucher) {
  if (!v.startDay && !v.endDay) return 'Tanpa batas'
  if (!v.endDay) return `Mulai ${day(v.startDay!)}`
  return v.startDay ? `${day(v.startDay)} - ${day(v.endDay)}` : `Sampai ${day(v.endDay)}`
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label>{children}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
}

export default function VoucherPage() {
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['kios-vouchers'], queryFn: () => request<VoucherList>(API) })
  const [editing, setEditing] = useState<Voucher | 'new' | null>(null)
  const [form, setForm] = useState<Form>(EMPTY)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const data = query.data
  const initial = editing && editing !== 'new' ? formOf(editing) : EMPTY
  const dirty = editing !== null && JSON.stringify(form) !== JSON.stringify(initial)
  const set = (changes: Partial<Form>) => setForm({ ...form, ...changes })

  function open(v: Voucher | 'new') {
    setEditing(v)
    setForm(v === 'new' ? EMPTY : formOf(v))
  }

  async function save() {
    if (form.some && !form.productIds.length) return toast.error('Pilih minimal satu produk.')
    setBusy(true)
    try {
      const body = {
        name: form.name, code: form.code, kind: form.kind, value: digits(form.value), maxAmount: form.kind === 'percent' ? digits(form.maxAmount) : '',
        minTotal: digits(form.minTotal), quota: digits(form.quota), startDay: form.startDay, endDay: form.endDay,
        productIds: form.some ? form.productIds : [], shown: form.shown,
      }
      if (editing === 'new') await request(API, 'POST', body)
      else await request(`${API}/${(editing as Voucher).id}`, 'PUT', body)
      await client.invalidateQueries({ queryKey: ['kios-vouchers'] })
      toast.success('Voucher disimpan.')
      setEditing(null)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') }
    finally { setBusy(false) }
  }

  async function remove() {
    if (!editing || editing === 'new') return
    try {
      await request(`${API}/${editing.id}`, 'DELETE')
      await client.invalidateQueries({ queryKey: ['kios-vouchers'] })
      toast.success('Voucher dihapus.')
      setEditing(null)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus.') }
  }

  const toggleProduct = (id: number, on: boolean) => set({ productIds: on ? [...form.productIds, id] : form.productIds.filter((p) => p !== id) })

  return <div className="space-y-6">
    <PageHeader title="Voucher" description="Kode potongan harga. Satu voucher per pesanan."
      actions={<Button onClick={() => open('new')}><Plus />Buat Voucher</Button>} />
    {query.isPending ? <p className="text-sm text-muted-foreground">Memuat...</p>
      : query.error ? <p className="text-sm text-destructive">{query.error.message}</p>
      : !data?.vouchers.length ? <EmptyState icon={TicketPercent} title="Belum ada voucher."
        description="Buat kode potongan untuk promo, lalu bagikan ke pembeli atau tampilkan di halaman produk."
        action={<Button onClick={() => open('new')}><Plus />Buat Voucher</Button>} />
      : <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b text-left text-xs text-muted-foreground"><tr>
            <th className="px-4 py-3 font-medium">Kode</th><th className="px-4 py-3 font-medium">Potongan</th>
            <th className="hidden px-4 py-3 font-medium sm:table-cell">Terpakai</th><th className="hidden px-4 py-3 font-medium md:table-cell">Berlaku</th>
            <th className="hidden px-4 py-3 font-medium sm:table-cell">Status</th>
          </tr></thead>
          <tbody>{data.vouchers.map((v) => {
            const s = status(v, data.today)
            return <tr key={v.id} className="cursor-pointer border-b last:border-0 hover:bg-muted/50" onClick={() => open(v)}>
              <td className="px-4 py-3"><button type="button" className="font-semibold tracking-wide hover:underline" onClick={(e) => { e.stopPropagation(); open(v) }}>{v.code}</button>
                <p className="max-w-48 truncate text-xs text-muted-foreground">{v.name}{v.shown ? '' : ' · Privat'}</p>
                <div className="mt-1.5 sm:hidden"><Badge variant={s.variant}>{s.label}</Badge></div></td>
              <td className="px-4 py-3">{voucherValue(v)}{v.minTotal > 0 && <p className="text-xs text-muted-foreground">Min. {rp(v.minTotal)}</p>}</td>
              <td className="hidden whitespace-nowrap px-4 py-3 tabular-nums sm:table-cell">{v.used}{v.quota !== null && ` / ${v.quota}`}</td>
              <td className="hidden whitespace-nowrap px-4 py-3 md:table-cell">{period(v)}</td>
              <td className="hidden px-4 py-3 sm:table-cell"><Badge variant={s.variant}>{s.label}</Badge></td>
            </tr>
          })}</tbody>
        </table>
      </div>}
    <FormSheet open={editing !== null} onOpenChange={(o) => { if (!o) setEditing(null) }} title={editing === 'new' ? 'Buat Voucher' : 'Ubah Voucher'}
      description={editing && editing !== 'new' ? `Terpakai ${editing.used}${editing.quota !== null ? ` dari ${editing.quota}` : ''} kali.` : undefined}
      dirty={dirty} busy={busy} onSubmit={() => void save()}
      footer={editing && editing !== 'new' && <Button type="button" variant="ghost" className="text-destructive" onClick={() => setDeleting(true)}><Trash2 />Hapus</Button>}>
      <Field id="v-name" label="Nama voucher" hint="Hanya untuk Anda; pembeli melihat kodenya.">
        <Input id="v-name" maxLength={60} value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
      <Field id="v-code" label="Kode" hint="3 sampai 20 huruf atau angka, tanpa spasi.">
        <Input id="v-code" className="uppercase" maxLength={20} autoComplete="off" value={form.code} onChange={(e) => set({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="v-kind" label="Jenis potongan">
          <select id="v-kind" className={SELECT} value={form.kind} onChange={(e) => set({ kind: e.target.value as VoucherKind })}>
            {Object.entries(VOUCHER_KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select></Field>
        <Field id="v-value" label={form.kind === 'percent' ? 'Persentase (%)' : 'Nominal (Rp)'}>
          <Input id="v-value" inputMode="numeric" value={form.value} onChange={(e) => set({ value: digits(e.target.value) })} /></Field>
      </div>
      {form.kind === 'percent' && <Field id="v-max" label="Potongan maksimal (Rp)" hint="Kosongkan jika tanpa batas.">
        <Input id="v-max" inputMode="numeric" value={form.maxAmount} onChange={(e) => set({ maxAmount: digits(e.target.value) })} /></Field>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="v-min" label="Minimal belanja (Rp)" hint="Kosongkan jika tanpa minimal.">
          <Input id="v-min" inputMode="numeric" value={form.minTotal} onChange={(e) => set({ minTotal: digits(e.target.value) })} /></Field>
        <Field id="v-quota" label="Kuota" hint="Kosongkan jika tanpa batas.">
          <Input id="v-quota" inputMode="numeric" value={form.quota} onChange={(e) => set({ quota: digits(e.target.value) })} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="v-start" label="Mulai"><Input id="v-start" type="date" value={form.startDay} onChange={(e) => set({ startDay: e.target.value })} /></Field>
        <Field id="v-end" label="Berakhir" hint="Berlaku sampai akhir hari ini."><Input id="v-end" type="date" value={form.endDay} onChange={(e) => set({ endDay: e.target.value })} /></Field>
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Berlaku untuk</legend>
        <label className="flex items-center gap-2 text-sm"><input type="radio" name="v-scope" checked={!form.some} onChange={() => set({ some: false })} />Semua produk</label>
        <label className="flex items-center gap-2 text-sm"><input type="radio" name="v-scope" checked={form.some} onChange={() => set({ some: true })} />Produk tertentu</label>
        {form.some && <div className="ml-6 max-h-56 space-y-2 overflow-y-auto rounded-md border p-3">
          {data?.products.length ? data.products.map((p) => <label key={p.id} className="flex items-center gap-2 text-sm">
            <Checkbox checked={form.productIds.includes(p.id)} onCheckedChange={(on) => toggleProduct(p.id, on === true)} />{p.title}</label>)
            : <p className="text-sm text-muted-foreground">Belum ada produk.</p>}
        </div>}
      </fieldset>
      <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={form.shown} onCheckedChange={(on) => set({ shown: on === true })} />
        <span>Tampilkan ke pembeli<span className="block text-xs text-muted-foreground">Kode muncul di halaman produk dan checkout. Jika tidak, voucher privat: hanya yang tahu kodenya.</span></span></label>
    </FormSheet>
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} title="Hapus voucher?" destructive confirmLabel="Hapus"
      description="Pesanan yang sudah memakai voucher ini tetap menyimpan kodenya." onConfirm={() => void remove()} />
  </div>
}
