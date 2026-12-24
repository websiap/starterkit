/** @jsxImportSource react */
import { useState } from 'react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { RequestError, request } from '@/ui/shared'
import { isError, parsePlan, rupiah, type FeeItem, type FeePrice, type Program } from '../contract'
import { addMonths, schedule, visitPeriod, type PlanType } from '../periods'
import { Field } from './fields'
import { GRADE_OPTIONS, fullDate } from './labels'
import { useBranch } from './branch'
import { useDefaults } from './me'

const URL = '/api/bimbel/programs'
const ALL = 'all'
const START = 'start'

export function ProgramDialog({ program, onClose }: { program?: Program; onClose: () => void }) {
  const { me } = useBranch()
  const [name, setName] = useState(program?.name ?? '')
  const [branch, setBranch] = useState(program?.branchId ? String(program.branchId) : ALL)
  return (
    <FormDialog title={program ? 'Ubah program' : 'Program baru'} description={program ? 'Siswa yang sudah terdaftar tidak berubah.' : 'Setelah disimpan, tambahkan komponen biayanya.'} submit="Simpan program" busyLabel="Menyimpan…" onClose={onClose}
      onSubmit={async () => {
        await request(program ? `${URL}/${program.id}` : URL, program ? 'PUT' : 'POST', { name, branchId: branch === ALL ? null : Number(branch), active: program?.active ?? true })
        toast.success('Program disimpan.'); onClose()
      }}>
      <Field label="Nama program" htmlFor="pg-name"><Input id="pg-name" value={name} onChange={e => setName(e.target.value)} placeholder="Intensif UTBK" maxLength={100} required /></Field>
      <Field label="Berlaku di" htmlFor="pg-branch">
        <Select value={branch} onValueChange={setBranch}>
          <SelectTrigger id="pg-branch" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>Semua cabang</SelectItem>{me?.branches.filter(item => item.active || String(item.id) === branch).map(item => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
    </FormDialog>
  )
}

const PLANS: { value: PlanType; label: string }[] = [{ value: 'one_time', label: 'Sekali' }, { value: 'recurring', label: 'Berkala' }, { value: 'installment', label: 'Cicilan' }, { value: 'credit', label: 'Paket sesi' }, { value: 'usage', label: 'Per kedatangan' }]

/** A fee item with its plan. The preview comes from the same function the server issues with. */
export function ItemSheet({ program, item, categories, onClose }: { program: Program; item?: FeeItem; categories: string[]; onClose: () => void }) {
  const defaults = useDefaults()
  const saved = item && (item.planType === 'recurring' || item.planType === 'installment') ? item.params : null
  const pack = item?.planType === 'credit' ? item.params : null
  const usage = item?.planType === 'usage' ? item.params : null
  const [name, setName] = useState(item?.name ?? '')
  const [category, setCategory] = useState(item?.category ?? '')
  const [planType, setPlanType] = useState<PlanType>(item?.planType ?? 'recurring')
  const [interval, setIntervalMonths] = useState(String(saved?.interval ?? 1))
  const [dueDay, setDueDay] = useState(saved ? (saved.dueDay === null ? START : String(saved.dueDay)) : '10')
  const [periods, setPeriods] = useState<number | null>(item?.planType === 'recurring' ? item.params.periods : null)
  const [prorate, setProrate] = useState(item?.planType === 'recurring' && item.params.prorate)
  const [dp, setDp] = useState<number | null>(item?.planType === 'installment' ? item.params.dp : 0)
  const [count, setCount] = useState<number | null>(item?.planType === 'installment' ? item.params.count : 3)
  const [sessions, setSessions] = useState<number | null>(pack?.sessions ?? 8)
  const [expiresDays, setExpiresDays] = useState<number | null>(pack ? pack.expiresDays : 60)
  const [absentUses, setAbsentUses] = useState(pack?.absentUses ?? false)
  const [absentCounts, setAbsentCounts] = useState(usage?.absentCounts ?? false)
  const [dueAfterDays, setDueAfterDays] = useState<number | null>(usage?.dueAfterDays ?? 7)
  const [required, setRequired] = useState(item?.required ?? true)
  const [active, setActive] = useState(item?.active ?? true)
  const [amount, setAmount] = useState<number | null>(item?.prices[0]?.amount ?? null)
  const [start, setStart] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const edit = <T,>(set: (value: T) => void) => (value: T) => { setDirty(true); set(value) }

  const raw = planType === 'recurring' ? { interval: Number(interval), periods, dueDay: dueDay === START ? null : Number(dueDay), prorate }
    : planType === 'installment' ? { dp: dp ?? 0, count, interval: Number(interval), dueDay: dueDay === START ? null : Number(dueDay) }
    : planType === 'credit' ? { sessions, expiresDays, absentUses } : planType === 'usage' ? { absentCounts, dueAfterDays } : {}
  const plan = parsePlan(planType, raw)
  const from = start || defaults?.today || ''
  const fee = isError(plan) || amount === null || !from ? null : { ...plan, name: name || 'Komponen', amount }, month = from.slice(0, 7)
  const rows = !fee ? [] : fee.planType === 'usage' ? [visitPeriod(fee, month, [[month, 8]], 1, `${addMonths(month, 1)}-01`)] : schedule(fee, from, defaults?.rounding ?? 1000, 7)

  async function submit() {
    setBusy(true); setErrors({})
    try {
      const body = { name, category, planType, params: raw, required, active, ...(item ? {} : { amount }) }
      await request(item ? `/api/bimbel/fee-items/${item.id}` : `${URL}/${program.id}/items`, item ? 'PUT' : 'POST', body)
      toast.success(item ? 'Komponen disimpan.' : 'Komponen dibuat. Berlaku untuk pendaftaran berikutnya.')
      onClose()
    } catch (error) {
      if (error instanceof RequestError) setErrors((error.data as { errors?: Record<string, string> }).errors ?? {})
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }

  const error = (key: string) => errors[key] && <p className="text-xs text-destructive" role="alert">{errors[key]}</p>
  const locked = item?.used ?? false
  return (
    <FormSheet open onOpenChange={(open) => { if (!open) onClose() }} title={item ? `Ubah ${item.name}` : `Komponen biaya, ${program.name}`}
      description={locked ? 'Komponen ini sudah dipakai siswa, jadi jenis tagihannya terkunci.' : 'Jenis tagihan terkunci setelah ada siswa yang memakainya.'}
      dirty={dirty} busy={busy} onSubmit={() => void submit()} submitLabel="Simpan komponen">
      <div className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nama" htmlFor="fi-name"><Input id="fi-name" value={name} onChange={e => edit(setName)(e.target.value)} placeholder="SPP" maxLength={100} aria-invalid={!!errors.name} />{error('name')}</Field>
          <Field label="Kategori di buku kas" htmlFor="fi-category"><Input id="fi-category" list="fi-categories" value={category} onChange={e => edit(setCategory)(e.target.value)} maxLength={60} aria-invalid={!!errors.category} /><datalist id="fi-categories">{categories.map(value => <option key={value} value={value} />)}</datalist>{error('category')}</Field>
        </div>
        <Field label="Jenis tagihan" htmlFor="fi-plan">
          <Select value={planType} disabled={locked} onValueChange={(value) => { edit(setPlanType)(value as PlanType); if (!item) setRequired(value !== 'credit') /* A program offers several sizes, of which a student takes one. */ }}>
            <SelectTrigger id="fi-plan" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{PLANS.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        {planType === 'credit' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Jumlah sesi" htmlFor="fi-sessions"><NumberInput id="fi-sessions" value={sessions} onChange={edit(setSessions)} min={1} max={200} disabled={locked} />{error('sessions')}</Field>
            <Field label="Berlaku berapa hari" htmlFor="fi-expires" hint="Dihitung sejak paketnya lunas. Kosongkan bila tanpa batas."><NumberInput id="fi-expires" value={expiresDays} onChange={edit(setExpiresDays)} min={1} max={3650} placeholder="Tanpa batas" disabled={locked} />{error('expiresDays')}</Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox checked={absentUses} onCheckedChange={value => edit(setAbsentUses)(value === true)} disabled={locked} />Alpa memakai sesi. Izin tidak pernah.</label>
          </div>
        )}
        {planType === 'usage' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Jatuh tempo, hari setelah terbit" htmlFor="fi-after"><NumberInput id="fi-after" value={dueAfterDays} onChange={edit(setDueAfterDays)} min={0} max={60} disabled={locked} />{error('dueAfterDays')}</Field>
            <label className="flex items-center gap-2 text-sm sm:pt-6"><Checkbox checked={absentCounts} onCheckedChange={value => edit(setAbsentCounts)(value === true)} disabled={locked} />Alpa ikut dihitung. Izin tidak pernah.</label>
          </div>
        )}
        {(planType === 'recurring' || planType === 'installment') && (
          <div className="grid gap-3 sm:grid-cols-2">
            {planType === 'installment' && <>
              <Field label="Uang muka (DP)" htmlFor="fi-dp"><NumberInput id="fi-dp" prefix="Rp" value={dp} onChange={edit(setDp)} min={0} disabled={locked} />{error('dp')}</Field>
              <Field label="Jumlah cicilan" htmlFor="fi-count"><NumberInput id="fi-count" value={count} onChange={edit(setCount)} min={1} max={60} disabled={locked} />{error('count')}</Field>
            </>}
            <Field label="Setiap" htmlFor="fi-interval">
              <Select value={interval} onValueChange={edit(setIntervalMonths)} disabled={locked}>
                <SelectTrigger id="fi-interval" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{[1, 3, 6, 12].map(value => <SelectItem key={value} value={String(value)}>{value === 1 ? 'Bulan' : `${value} bulan`}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Jatuh tempo" htmlFor="fi-due">
              <Select value={dueDay} onValueChange={edit(setDueDay)} disabled={locked}>
                <SelectTrigger id="fi-due" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value={START}>Tanggal mulai siswa</SelectItem>{Array.from({ length: 31 }, (_, i) => <SelectItem key={i + 1} value={String(i + 1)}>{i === 30 ? 'Akhir bulan' : `Tanggal ${i + 1}`}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            {planType === 'recurring' && <>
              <Field label="Berapa kali" htmlFor="fi-periods" hint="Kosongkan bila tanpa batas."><NumberInput id="fi-periods" value={periods} onChange={edit(setPeriods)} min={1} max={120} placeholder="Tanpa batas" disabled={locked} />{error('periods')}</Field>
              <label className="flex items-center gap-2 text-sm sm:pt-6"><Checkbox checked={prorate} onCheckedChange={value => edit(setProrate)(value === true)} disabled={locked} />Prorata di periode pertama</label>
            </>}
          </div>
        )}
        {!item && <Field label={planType === 'installment' ? 'Harga total, semua kelas' : planType === 'credit' ? 'Harga satu paket, semua kelas' : planType === 'usage' ? 'Harga per kunjungan, semua kelas' : 'Harga, semua kelas'} htmlFor="fi-amount" hint="Berlaku mulai bulan ini. Harga per kelas bisa diatur setelah disimpan."><NumberInput id="fi-amount" prefix="Rp" value={amount} onChange={edit(setAmount)} min={0} />{error('amount')}</Field>}
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={required} onCheckedChange={value => edit(setRequired)(value === true)} />Wajib untuk setiap siswa program ini</label>
        {item && <label className="flex items-center gap-3 text-sm"><Switch checked={active} onCheckedChange={edit(setActive)} />Dipakai untuk pendaftaran baru</label>}
        <section className="space-y-2 rounded-lg border p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2 font-medium"><label htmlFor="fi-start">Contoh: siswa mulai</label><Input id="fi-start" type="date" className="h-8 w-40" value={from} onChange={e => setStart(e.target.value)} /></div>
          {rows.length === 0 ? <p className="text-muted-foreground">{isError(plan) ? plan.error : 'Isi harga untuk melihat jadwalnya.'}</p> : <>
            <ul className="divide-y">{rows.slice(0, 6).map(row => <li key={row.key} className="flex justify-between gap-3 py-1.5"><span>{row.description}<span className="block text-xs text-muted-foreground">jatuh tempo {fullDate(row.dueOn)}</span></span><span className="whitespace-nowrap tabular-nums">{rupiah(row.amount ?? 0)}</span></li>)}</ul>
            {planType === 'credit' && <p className="text-xs text-muted-foreground">Paket berikutnya dipesan dengan Isi ulang paket.</p>}
            {planType === 'usage' && <p className="text-xs text-muted-foreground">Dihitung dari kehadiran. Bulan tanpa kunjungan tidak ditagih.</p>}
            {rows.length > 6 && <p className="text-xs text-muted-foreground">dan seterusnya</p>}
          </>}
        </section>
      </div>
    </FormSheet>
  )
}

/** A new price row, or a change of one no enrollment copied yet. `grade` presets the range. */
export function PriceDialog({ item, price, grade, onClose }: { item: FeeItem; price?: FeePrice; grade?: number; onClose: () => void }) {
  const defaults = useDefaults()
  const [min, setMin] = useState(String(price?.gradeMin ?? grade ?? 1))
  const [max, setMax] = useState(String(price?.gradeMax ?? grade ?? 6))
  const [amount, setAmount] = useState<number | null>(price?.amount ?? null)
  const [month, setMonth] = useState(price?.validFrom.slice(0, 7) ?? '')
  const from = month || defaults?.today.slice(0, 7) || ''
  const select = (id: string, value: string, set: (value: string) => void) => (
    <Select value={value} onValueChange={set}><SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger><SelectContent>{GRADE_OPTIONS.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select>
  )
  return (
    <FormDialog title={price ? `Ubah harga ${item.name}` : `Harga ${item.name}`} description="Siswa yang sudah terdaftar tetap memakai harganya sampai Anda menerapkan harga baru." submit="Simpan harga" busyLabel="Menyimpan…" canSubmit={amount !== null && !!from} onClose={onClose}
      onSubmit={async () => {
        const body = { gradeMin: Number(min), gradeMax: Number(max), amount, validFrom: `${from}-01` }
        await request(price ? `/api/bimbel/fee-prices/${price.id}` : `/api/bimbel/fee-items/${item.id}/prices`, price ? 'PUT' : 'POST', body)
        toast.success('Harga disimpan.'); onClose()
      }}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Dari kelas" htmlFor="pr-min">{select('pr-min', min, setMin)}</Field>
        <Field label="Sampai kelas" htmlFor="pr-max">{select('pr-max', max, setMax)}</Field>
      </div>
      <Field label={item.planType === 'installment' ? 'Harga total' : item.planType === 'credit' ? 'Harga satu paket' : item.planType === 'usage' ? 'Harga per kunjungan' : 'Harga'} htmlFor="pr-amount"><NumberInput id="pr-amount" prefix="Rp" value={amount} onChange={setAmount} min={0} /></Field>
      <Field label="Berlaku mulai" htmlFor="pr-from"><Input id="pr-from" type="month" value={from} onChange={e => setMonth(e.target.value)} required /></Field>
    </FormDialog>
  )
}
