/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Percent } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { NumberInput } from '@/ui/NumberInput'
import { EmptyState } from '@/ui/page'
import { request } from '@/ui/shared'
import { discountText, rupiah, type Discount, type DiscountRow, type Enrollment, type EnrollmentFee } from '../contract'
import { addMonths, monthLabel, upcoming } from '../periods'
import { Field } from './fields'
import { useDefaults } from './me'

const URL = '/api/bimbel/discounts'

/** The tab `Diskon` of the program page: what the central admin defines. */
export function DiscountList({ onEdit }: { onEdit: (discount: DiscountRow) => void }) {
  const query = useQuery<{ items: DiscountRow[] }>({ queryKey: [URL] })
  const items = query.data?.items ?? []
  const toggle = async ({ id, name, kind, value, active }: DiscountRow) => {
    await request(`${URL}/${id}`, 'PUT', { name, kind, value, active: !active })
    toast.success(active ? `${name} nonaktif; siswa yang memakainya tetap mendapatkannya.` : `${name} aktif.`)
  }
  if (query.isLoading) return <Skeleton className="h-40 w-full" />
  return (
    <div className="space-y-3">
      {items.length === 0 ? <EmptyState icon={Percent} title="Belum ada diskon" description="Buat diskon seperti Diskon saudara, lalu pasang di Kartu siswa atau saat mendaftarkan ke program." /> : (
        <div className="rounded-lg border"><Table>
          <TableHeader><TableRow><TableHead>Diskon</TableHead><TableHead className="text-right">Potongan</TableHead><TableHead className="hidden text-right sm:table-cell">Dipakai</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>{items.map(item => (
            <TableRow key={item.id} className={item.active ? undefined : 'opacity-60'}>
              <TableCell className="font-medium whitespace-normal">{item.name} {!item.active && <Badge variant="outline">Nonaktif</Badge>}<span className="block text-xs font-normal text-muted-foreground sm:hidden">{item.students} siswa</span></TableCell>
              <TableCell className="text-right tabular-nums">{discountText(item)}</TableCell>
              <TableCell className="hidden text-right sm:table-cell">{item.students} siswa</TableCell>
              <TableCell><div className="flex flex-col items-end sm:flex-row sm:justify-end">
                <Button size="sm" variant="ghost" onClick={() => onEdit(item)}>Ubah</Button>
                <Button size="sm" variant="ghost" onClick={() => void toggle(item).catch((error: Error) => toast.error(error.message))}>{item.active ? 'Nonaktifkan' : 'Aktifkan'}</Button>
              </div></TableCell>
            </TableRow>
          ))}</TableBody>
        </Table></div>
      )}
      <p className="text-xs text-muted-foreground">Admin memasang diskon di Kartu siswa atau saat mendaftarkan ke program. Potongannya disalin ke siswa, jadi mengubahnya di sini tidak mengubah siswa yang sudah memakainya. Persen dihitung dulu, lalu potongan tetap; tagihan tidak pernah di bawah Rp 0.</p>
    </div>
  )
}

export function DiscountForm({ discount, onClose }: { discount?: DiscountRow; onClose: () => void }) {
  const [name, setName] = useState(discount?.name ?? '')
  const [kind, setKind] = useState<Discount['kind']>(discount?.kind ?? 'percent')
  const [value, setValue] = useState<number | null>(discount?.value ?? null)
  return (
    <FormDialog title={discount ? 'Ubah diskon' : 'Diskon baru'} description={discount ? 'Siswa yang sudah memakainya tidak berubah.' : 'Setelah disimpan, pasang diskonnya di Kartu siswa atau saat mendaftarkan ke program.'} submit="Simpan diskon" busyLabel="Menyimpan…" canSubmit={value !== null} onClose={onClose}
      onSubmit={async () => {
        await request(discount ? `${URL}/${discount.id}` : URL, discount ? 'PUT' : 'POST', { name, kind, value, active: discount?.active ?? true })
        toast.success(discount ? 'Tersimpan. Siswa yang sudah memakainya tidak berubah.' : 'Diskon dibuat.'); onClose()
      }}>
      <Field label="Nama" htmlFor="dc-name"><Input id="dc-name" value={name} onChange={e => setName(e.target.value)} placeholder="Diskon saudara" maxLength={100} required /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Jenis" htmlFor="dc-kind">
          <Select value={kind} onValueChange={next => setKind(next as Discount['kind'])}>
            <SelectTrigger id="dc-kind" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="percent">Persen</SelectItem><SelectItem value="fixed">Nominal tetap</SelectItem></SelectContent>
          </Select>
        </Field>
        <Field label="Besarnya" htmlFor="dc-value"><NumberInput key={kind} id="dc-value" prefix={kind === 'fixed' ? 'Rp' : undefined} suffix={kind === 'percent' ? '%' : undefined} value={value} onChange={setValue} min={1} max={kind === 'percent' ? 100 : undefined} /></Field>
      </div>
      <p className="text-xs text-muted-foreground">Nominal tetap dipotong di setiap tagihan biaya itu, juga di setiap cicilan.</p>
    </FormDialog>
  )
}

/** The discounts of a fee that apply this month or later. */
export const currentDiscounts = (fee: EnrollmentFee, month: string) => fee.discounts.filter(item => item.validTo === null || item.validTo >= month)

/** `Beri diskon`: attaches one to a fee of an enrollment, or ends one, with the next invoices as they will be. */
export function FeeDiscountDialog({ studentName, enrollment, fee, options, onClose }: { studentName: string; enrollment: Enrollment; fee: EnrollmentFee; options: Discount[]; onClose: () => void }) {
  const defaults = useDefaults()
  const month = defaults?.today.slice(0, 7) ?? ''
  const [picked, setPicked] = useState(options[0] ? String(options[0].id) : '')
  const [start, setStart] = useState<string | null>(null)
  const [to, setTo] = useState('')
  const [ending, setEnding] = useState(false)
  // A package can be ordered today, and this month's visits are billed later; other fees have this month's invoice already.
  const now = fee.planType === 'credit' || fee.planType === 'usage'
  const from = start ?? (month && (now ? month : addMonths(month, 1)))
  const chosen = options.find(item => String(item.id) === picked)
  const extra = chosen && from ? [{ kind: chosen.kind, value: chosen.value, validFrom: from, validTo: to || null }] : []
  const rows = month ? upcoming({ ...fee, discounts: [...fee.discounts, ...extra] }, enrollment.startOn, now && from > month ? from : month, defaults!.rounding, 6, fee.held, enrollment.pauses) : []
  const end = async (id: number, name: string) => {
    setEnding(true)
    try {
      const { lastMonth } = await request<{ lastMonth: string | null }>(`/api/bimbel/fee-discounts/${id}/end`, 'POST', {})
      toast.success(lastMonth ? `${name} berakhir setelah ${monthLabel(lastMonth)}.` : `${name} dihapus sebelum sempat dipakai.`)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') } finally { setEnding(false) }
  }
  return (
    <FormDialog title={`Diskon ${fee.name}`} description={`${studentName}, ${enrollment.programName}. Hanya untuk biaya ini.`} submit="Pasang diskon" busyLabel="Menyimpan…" canSubmit={!!chosen} onClose={onClose}
      onSubmit={async () => {
        await request(`/api/bimbel/enrollment-fees/${fee.id}/discounts`, 'POST', { discountId: Number(picked), from, to: to || null })
        toast.success('Diskon dipasang. Tagihan yang sudah terbit tidak berubah.'); onClose()
      }}>
      {fee.discounts.length > 0 && (
        <ul className="divide-y rounded-lg border text-sm">{fee.discounts.map(item => (
          <li key={item.id} className="flex items-center gap-2 p-3">
            <span className="min-w-0 flex-1">{item.name} {discountText(item)}<span className="block text-xs text-muted-foreground">{monthLabel(item.validFrom)} – {item.validTo ? monthLabel(item.validTo) : 'seterusnya'}</span></span>
            {(item.validTo === null || item.validTo > month) && <Button type="button" size="sm" variant="ghost" disabled={ending} onClick={() => void end(item.id, item.name)}>Akhiri</Button>}
          </li>
        ))}</ul>
      )}
      {options.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada diskon yang aktif. Admin Pusat membuatnya di halaman Program.</p> : <>
        <Field label="Tambah diskon" htmlFor="fd-discount">
          <Select value={picked} onValueChange={setPicked}>
            <SelectTrigger id="fd-discount" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{options.map(item => <SelectItem key={item.id} value={String(item.id)}>{item.name} ({discountText(item)})</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Mulai bulan" htmlFor="fd-from"><Input id="fd-from" type="month" value={from} onChange={e => setStart(e.target.value)} /></Field>
          <Field label="Sampai bulan" htmlFor="fd-to" hint="Kosongkan bila seterusnya."><Input id="fd-to" type="month" value={to} min={from} onChange={e => setTo(e.target.value)} /></Field>
        </div>
      </>}
      <section className="rounded-lg bg-muted/60 p-3 text-sm" aria-live="polite">
        <h3 className="text-xs text-muted-foreground">{fee.planType === 'usage' ? 'Contoh untuk 8 kunjungan' : 'Tagihan berikutnya'}</h3>
        {rows.length === 0 ? <p>{enrollment.pauses.some(pause => pause.toOn === null) ? 'Program sedang cuti, jadi tidak ada yang ditagih sampai siswa kembali.' : 'Tidak ada lagi yang akan ditagih.'}</p> : rows.map(row => (
          <div key={row.key} className="flex justify-between gap-4 py-0.5"><span>{row.description}</span><span className="whitespace-nowrap tabular-nums">{row.discount > 0 && <s className="text-xs text-muted-foreground">{rupiah(row.amount!)}</s>} {rupiah(row.amount! - row.discount)}</span></div>
        ))}
      </section>
    </FormDialog>
  )
}
