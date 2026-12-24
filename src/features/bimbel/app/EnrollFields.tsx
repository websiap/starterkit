/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { RequestError, request } from '@/ui/shared'
import { discountText, gradeLabel, rupiah, type BilledBefore, type Discount, type EnrollResult, type FeeItem, type PayMethod, type Program, type ProgramList, type ReceiptSummary, type Student } from '../contract'
import { planText } from '../periods'
import { billedAgain, listPrice, previewEnroll } from '../preview'
import { branchParam } from './branch'
import { Field, MethodSelect } from './fields'
import { fullDate, notify } from './labels'
import { useDefaults } from './me'
import { PaidDialog } from './receipts'

// The program choice of a registration and of `Daftarkan ke program`: program, start, components, discount, payment, and
// a preview of what is issued at once.

const NONE = 'none'

/** Programs that take enrollments in a branch, with their active components. */
export function useOpenPrograms(branchId: number | null): Program[] | null {
  const query = useQuery<ProgramList>({ queryKey: [`/api/bimbel/programs${branchParam(branchId)}`], enabled: branchId !== null })
  return query.data?.items.filter(program => program.active).map(program => ({ ...program, items: program.items.filter(item => item.active) })).filter(program => program.items.length > 0) ?? null
}

/** The discounts an admin may attach, from the same answer as the programs. */
export const useDiscounts = (branchId: number | null) => useQuery<ProgramList>({ queryKey: [`/api/bimbel/programs${branchParam(branchId)}`], enabled: branchId !== null }).data?.discounts ?? []

/** Picks a program, or none. The first one is preselected. */
export function ProgramSelect({ id, programs, value, onChange, optional }: { id: string; programs: Program[]; value: string; onChange: (value: string) => void; optional: boolean }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className="w-full"><SelectValue placeholder="Pilih program" /></SelectTrigger>
      <SelectContent>{programs.map(program => <SelectItem key={program.id} value={String(program.id)}>{program.name}</SelectItem>)}{optional && <SelectItem value={NONE}>Tanpa program dulu</SelectItem>}</SelectContent>
    </Select>
  )
}

/** A session package or a fee per visit: an enrollment takes one. */
const countsLessons = (item: FeeItem) => item.planType === 'credit' || item.planType === 'usage'

export function useEnrollment(programs: Program[] | null, options: Discount[] = []) {
  const today = useDefaults()?.today ?? ''
  const [picked, setPicked] = useState<string | null>(null)
  const [start, setStart] = useState('')
  const [skipped, setSkipped] = useState<number[]>([])
  /** The session package or fee per visit picked: at most one. Undefined until it is touched. */
  const [pack, setPack] = useState<number | null | undefined>(undefined)
  const [discount, setDiscount] = useState<number | null>(0)
  const [picks, setPicks] = useState<Record<number, number>>({})
  const [payNow, setPayNow] = useState(true)
  const [method, setMethod] = useState<PayMethod>('tunai')
  const choice = picked ?? (programs?.length ? String(programs[0]!.id) : NONE)
  const program = programs?.find(item => String(item.id) === choice) ?? null
  const startOn = start || today
  const packs = program?.items.filter(countsLessons) ?? []
  const packId = packs.find(item => item.required)?.id ?? (pack === undefined ? packs[0]?.id : pack)
  const items = program?.items.filter(item => countsLessons(item) ? item.id === packId : item.required || !skipped.includes(item.id)) ?? []
  const discounts = items.flatMap((item) => { const found = options.find(option => option.id === picks[item.id]); return found ? [{ itemId: item.id, discount: found }] : [] })
  return {
    choice, program, startOn, items, skipped, discount, options, discounts, payNow, method,
    setProgram: (value: string) => { setPicked(value); setSkipped([]); setPack(undefined); setDiscount(0); setPicks({}) }, pickDiscount: (itemId: number, id: number) => setPicks(current => ({ ...current, [itemId]: id })), setStart, setDiscount, setPayNow, setMethod,
    /** Whether an item is always taken, or, a package, ruled out by one that is. */
    fixed: (item: FeeItem) => item.required || (countsLessons(item) && packs.some(other => other.required)),
    toggle: (item: FeeItem) => countsLessons(item) ? setPack(packId === item.id ? null : item.id) : setSkipped(current => current.includes(item.id) ? current.filter(other => other !== item.id) : [...current, item.id]),
    /** True once the person changed something. */
    dirty: picked !== null || start !== '' || skipped.length > 0 || pack !== undefined || discount !== 0 || discounts.length > 0 || !payNow || method !== 'tunai',
    /** What the server takes. `programId: null` registers without a program. */
    body: program ? { programId: program.id, startOn, items: items.filter(item => !item.required).map(item => item.id), discount: discount ?? 0, discounts: discounts.map(({ itemId, discount: { id } }) => ({ itemId, discountId: id })), payNow, method } : { programId: null },
  }
}
export type EnrollmentForm = ReturnType<typeof useEnrollment>

export function EnrollFields({ form, programs, grade, optional = false, billed = [], errors }: { form: EnrollmentForm; programs: Program[] | null; /** Null until the class is chosen. */ grade: number | null; optional?: boolean; /** What earlier enrollments were billed for. */ billed?: BilledBefore[]; errors: Record<string, string> }) {
  const defaults = useDefaults()
  if (!programs || !defaults) return <Skeleton className="h-40 w-full" />
  const error = (key: string) => errors[key] && <p className="text-xs text-destructive" role="alert">{errors[key]}</p>
  const month = form.startOn.slice(0, 7)
  const again = billedAgain(form.items, form.startOn, billed)
  return (
    <div className="grid gap-4 rounded-lg border bg-muted/40 p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Program" htmlFor="en-program"><ProgramSelect id="en-program" programs={programs} value={form.choice} onChange={form.setProgram} optional={optional} />{error('programId')}</Field>
        {form.program && <Field label="Mulai" htmlFor="en-start"><Input id="en-start" type="date" value={form.startOn} onChange={e => form.setStart(e.target.value)} required />{error('startOn')}</Field>}
      </div>
      {form.program && <>
        <ul className="space-y-2 text-sm" aria-label="Komponen biaya">
          {form.program.items.map((item) => {
            const price = grade === null ? null : listPrice(item.prices, grade, month)
            return (
              <li key={item.id} className="space-y-1"><label className="flex items-start gap-2">
                <Checkbox className="mt-0.5" checked={form.items.includes(item)} disabled={form.fixed(item)} onCheckedChange={() => form.toggle(item)} />
                <span className="min-w-0 flex-1">{item.name} {!item.required && <Badge variant="outline">Pilihan</Badge>}<span className="block text-xs text-muted-foreground">{planText(item)}</span></span>
                {grade !== null && <span className={price === null ? 'text-right text-amber-700' : 'whitespace-nowrap tabular-nums'}>{price === null ? 'belum ada harga' : rupiah(price)}</span>}
              </label>
              {item.planType !== 'one_time' && form.options.length > 0 && form.items.includes(item) && (
                <Select value={String(form.discounts.find(({ itemId }) => itemId === item.id)?.discount.id ?? NONE)} onValueChange={value => form.pickDiscount(item.id, Number(value))}>
                  <SelectTrigger size="sm" className="ml-6 max-w-[calc(100%-1.5rem)] text-xs" aria-label={`Diskon ${item.name}`}><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value={NONE}>Tanpa diskon</SelectItem>{form.options.map(option => <SelectItem key={option.id} value={String(option.id)}>{option.name} ({discountText(option)})</SelectItem>)}</SelectContent>
                </Select>
              )}</li>
            )
          })}
        </ul>
        {error('items')}{error('discounts')}
        {again.length > 0 && (
          <Alert className="border-amber-300 bg-amber-50 text-amber-900">
            <TriangleAlert />
            <AlertTitle className="line-clamp-none">Sudah pernah ditagih, akan ditagih lagi</AlertTitle>
            <AlertDescription className="text-amber-900">
              <ul className="list-disc pl-4">{again.map((line, i) => <li key={i} className="break-words">{line.description}{line.number && ` (${line.number})`}</li>)}</ul>
              <p>Anda tetap bisa menyimpan. Supaya tidak ditagih dua kali, ubah tanggal mulai, isi diskon biaya awal, atau batalkan tagihan lama yang belum dibayar.</p>
            </AlertDescription>
          </Alert>
        )}
        {grade === null ? <p className="text-sm text-muted-foreground">Pilih kelas untuk melihat harga dan tagihannya.</p> : <Preview form={form} grade={grade} error={error('discount')} />}
      </>}
    </div>
  )
}

function Preview({ form, grade, error }: { form: EnrollmentForm; grade: number; error: React.ReactNode }) {
  const defaults = useDefaults()!
  const preview = previewEnroll(form.items, grade, form.startOn, form.discount ?? 0, defaults.today, defaults.rounding, form.discounts)
  return <>
    {(preview.oneTime > 0 || form.discount !== 0) && <Field label="Diskon biaya awal" htmlFor="en-discount" hint={(form.discount ?? 0) > preview.oneTime ? `Paling banyak ${rupiah(preview.oneTime)}.` : undefined}><NumberInput id="en-discount" prefix="Rp" value={form.discount} onChange={form.setDiscount} min={0} max={preview.oneTime} />{error}</Field>}
    {preview.upfront > 0 && (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex flex-1 basis-52 items-center gap-2"><Checkbox checked={form.payNow} onCheckedChange={(value) => form.setPayNow(value === true)} />Biaya awal langsung dibayar, termasuk DP{form.items.some(item => item.planType === 'credit') && ' dan paket pertama'}</label>
        {form.payNow && <div className="w-32"><MethodSelect id="en-method" value={form.method} onChange={form.setMethod} /></div>}
      </div>
    )}
    <section className="space-y-2 text-sm" aria-live="polite">
      <h3 className="font-medium">Terbit sekarang</h3>
      {preview.invoices.length === 0 && <p className="text-muted-foreground">Belum ada tagihan untuk tanggal mulai ini.</p>}
      {preview.invoices.map(invoice => (
        <div key={invoice.dueOn} className="space-y-1 rounded-md border bg-background p-3">
          <div className="text-xs text-muted-foreground">Jatuh tempo {fullDate(invoice.dueOn)}</div>
          {invoice.lines.map((line, i) => <div key={i} className="flex justify-between gap-4"><span>{line.description}{line.discount > 0 && <span className="text-xs text-muted-foreground"> (diskon {rupiah(line.discount)})</span>}</span><span className="whitespace-nowrap tabular-nums">{rupiah(line.amount - line.discount)}</span></div>)}
        </div>
      ))}
      {form.items.some(item => item.planType === 'usage') && <p className="text-muted-foreground">Kunjungan dihitung dari kehadiran dan ditagih awal bulan berikutnya.</p>}
      {preview.later.length > 0 && <details><summary className="cursor-pointer text-muted-foreground">{preview.later.length} cicilan berikutnya</summary>{preview.later.map(period => <div key={period.description} className="flex justify-between gap-4 py-0.5"><span>{period.description}, {fullDate(period.dueOn)}</span><span className="whitespace-nowrap tabular-nums">{rupiah(period.amount! - period.discount)}</span></div>)}</details>}
      {preview.unpriced.length > 0 && <p className="text-amber-700">Belum ada harga untuk {gradeLabel(grade)}: {preview.unpriced.join(', ')}. Tidak ditagih sampai Admin Pusat mengisinya.</p>}
      {form.payNow && preview.upfront > 0 && <div className="flex justify-between gap-4 font-medium"><span>{form.method === 'transfer' && defaults.verifyTransfers ? 'Ditransfer, menunggu verifikasi' : 'Dibayar sekarang, dengan kwitansi'}</span><span className="whitespace-nowrap tabular-nums">{rupiah(preview.upfront)}</span></div>}
    </section>
  </>
}

/** What a finished enrollment says, for a toast. */
export const issuedText = (result: Pick<EnrollResult, 'invoices' | 'receipt'>) => result.receipt ? result.receipt.number ? ` Kwitansi ${result.receipt.number}.` : ' Transfernya menunggu verifikasi.' : result.invoices ? ` ${result.invoices} tagihan terbit.` : ''

/** `Daftarkan ke program`: another program for a student who is already registered. */
export function EnrollSheet({ student, taken, billed, onClose }: { student: Student; /** Programs the student is active in. */ taken: number[]; billed: BilledBefore[]; onClose: () => void }) {
  const programs = useOpenPrograms(student.branchId)?.filter(program => !taken.includes(program.id)) ?? null
  const form = useEnrollment(programs, useDiscounts(student.branchId))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState<ReceiptSummary | null>(null)

  async function submit() {
    if (!form.program) return void toast.error('Pilih program.')
    setBusy(true); setErrors({})
    try {
      const result = await request<EnrollResult>(`/api/bimbel/students/${student.id}/enrollments`, 'POST', form.body)
      toast.success(`${student.name} terdaftar di ${form.program.name}.${issuedText(result)}`)
      notify(result.notices, toast)
      if (result.receipt) setReceipt(result.receipt); else onClose()
    } catch (error) {
      if (error instanceof RequestError && error.status === 400) setErrors((error.data as { errors?: Record<string, string> }).errors ?? {})
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }

  if (receipt) return <PaidDialog payment={receipt} onClose={onClose} />
  return (
    <FormSheet open onOpenChange={(open) => { if (!open) onClose() }} title={`Daftarkan ${student.name} ke program`} description="Harga disalin sekarang dan tetap, sampai Anda menerapkan harga baru." dirty={form.dirty} busy={busy} onSubmit={() => void submit()} submitLabel="Daftarkan">
      {programs?.length === 0 ? <p className="text-sm text-muted-foreground">Siswa sudah ikut semua program di cabangnya.</p> : <EnrollFields form={form} programs={programs} grade={student.grade} billed={billed} errors={errors} />}
    </FormSheet>
  )
}
