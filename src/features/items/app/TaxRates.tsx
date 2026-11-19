/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Ban, CheckCircle2, Pencil, Plus, Star, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { formatNumber } from '@/ui/number'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { RequestError, request } from '@/ui/shared'
import { accountType } from '@/features/ledger/account-types'
import type { Account } from '@/features/ledger/contract'
import { Field } from '@/features/ledger/app/ui'
import type { TaxRate, TaxRateInput } from '../contract'

const KIND_LABELS: Record<TaxRate['kind'], string> = { output: 'Penjualan', input: 'Pembelian', both: 'Penjualan dan pembelian' }
export const percent = (rate: number) => `${formatNumber(rate, { decimals: 2, trimZeros: true })}%`

type Errors = Partial<Record<keyof TaxRateInput | 'form', string>>
const emptyForm = (rate: TaxRate | null): TaxRateInput => rate
  ? { name: rate.name, code: rate.code, rate: rate.rate, kind: rate.kind, outputAccountId: rate.output_account_id, inputAccountId: rate.input_account_id, isDefault: rate.is_default }
  : { name: '', code: '', rate: 1100, kind: 'both', outputAccountId: null, inputAccountId: null, isDefault: false }

/** /admin/taxes: the tax rates documents can use, which accounts they post to, and the default for new documents. */
export default function TaxRates() {
  const { data, isPending, error, refetch } = useQuery<{ items: TaxRate[] }>({ queryKey: ['/api/tax-rates'] })
  const [editing, setEditing] = useState<TaxRate | 'new' | null>(null)
  const [deleting, setDeleting] = useState<TaxRate | null>(null)
  const rates = data?.items ?? []

  async function toggle(rate: TaxRate) {
    try {
      await request(`/api/admin/tax-rates/${rate.id}/active`, 'POST', { active: !rate.active })
      toast.success(rate.active ? `${rate.name} dinonaktifkan.` : `${rate.name} diaktifkan.`)
    } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mengubah tarif.') }
  }

  async function makeDefault(rate: TaxRate) {
    try {
      await request(`/api/admin/tax-rates/${rate.id}`, 'PUT', { name: rate.name, code: rate.code, rate: rate.rate, kind: rate.kind, outputAccountId: rate.output_account_id, inputAccountId: rate.input_account_id, isDefault: true })
      toast.success(`${rate.name} menjadi tarif bawaan.`)
    } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mengubah tarif.') }
  }

  return <div className="space-y-6">
    <PageHeader title="Pajak" description="Tarif pajak untuk penjualan dan pembelian. Tarif bawaan terpilih otomatis di dokumen baru."
      actions={<Button onClick={() => setEditing('new')}><Plus />Tarif baru</Button>} />
    {isPending ? <div className="space-y-2">{Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-10 w-full" />)}</div>
      : error ? <EmptyState title="Gagal memuat tarif pajak." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nama</TableHead>
              <TableHead className="text-right">Tarif</TableHead>
              <TableHead className="hidden md:table-cell">Dipakai untuk</TableHead>
              <TableHead className="hidden lg:table-cell">Akun</TableHead>
              <TableHead className="w-10"><span className="sr-only">Aksi</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rates.map((rate) => <TableRow key={rate.id} className={rate.active ? undefined : 'text-muted-foreground'}>
              <TableCell>
                <span className="flex flex-wrap items-center gap-1.5">
                  <button type="button" className="font-medium hover:underline" onClick={() => setEditing(rate)}>{rate.name}</button>
                  <span className="font-mono text-xs text-muted-foreground">{rate.code}</span>
                  {rate.is_default && <Badge variant="secondary">Bawaan</Badge>}
                  {!rate.active && <Badge variant="outline">Nonaktif</Badge>}
                </span>
              </TableCell>
              <TableCell className="text-right tabular-nums">{percent(rate.rate)}</TableCell>
              <TableCell className="hidden md:table-cell">{KIND_LABELS[rate.kind]}</TableCell>
              <TableCell className="hidden text-xs lg:table-cell">
                {rate.kind !== 'input' && <p>Keluaran: {rate.output_account_name ?? 'PPN Keluaran (akun sistem)'}</p>}
                {rate.kind !== 'output' && <p>Masukan: {rate.input_account_name ?? 'PPN Masukan (akun sistem)'}</p>}
              </TableCell>
              <TableCell><RowActions label={`Aksi untuk ${rate.name}`} actions={[
                { label: 'Ubah', icon: Pencil, onSelect: () => setEditing(rate) },
                { label: 'Jadikan bawaan', icon: Star, onSelect: () => void makeDefault(rate), hidden: rate.is_default || !rate.active },
                { label: rate.active ? 'Nonaktifkan' : 'Aktifkan', icon: rate.active ? Ban : CheckCircle2, onSelect: () => void toggle(rate) },
              ]} danger={[{ label: rate.used > 0 ? 'Hapus (sudah dipakai)' : 'Hapus', icon: Trash2, onSelect: () => setDeleting(rate), disabled: rate.used > 0 }]} /></TableCell>
            </TableRow>)}
          </TableBody>
        </Table>
      </div>}
    <TaxSheet target={editing} onClose={() => setEditing(null)} />
    <ConfirmDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null) }} title={`Hapus ${deleting?.name ?? ''}?`}
      description="Tarif dihapus dari daftar. Tindakan ini tidak bisa dibatalkan." confirmLabel="Hapus" destructive
      onConfirm={async () => { const rate = deleting!; await request(`/api/admin/tax-rates/${rate.id}`, 'DELETE'); toast.success(`${rate.name} dihapus.`) }} />
  </div>
}

function TaxSheet({ target, onClose }: { target: TaxRate | 'new' | null; onClose: () => void }) {
  const editing = target && target !== 'new' ? target : null
  const [form, setForm] = useState<TaxRateInput>(() => emptyForm(editing))
  const [initial, setInitial] = useState(form)
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] }).data?.items ?? []

  useEffect(() => {
    if (!target) return
    const next = emptyForm(editing)
    setForm(next); setInitial(next); setErrors({})
    // Only when another record is opened.
  }, [target])

  const postable = (root: string) => accounts.filter((a) => a.active && a.children === 0 && accountType(a.type)?.root === root && a.type !== 'accounts-payable')
  const option = (a: Account): ComboboxOption => ({ value: String(a.id), label: a.name, hint: a.code })
  const search = (root: string) => async (query: string) => {
    const words = query.trim().toLowerCase()
    return postable(root).filter((a) => !words || `${a.code} ${a.name}`.toLowerCase().includes(words)).slice(0, 50).map(option)
  }
  const picked = (id: number | null) => { const a = accounts.find((x) => x.id === id); return a ? option(a) : id !== null ? { value: String(id), label: `#${id}` } : null }
  const system = (key: string) => accounts.find((a) => a.system_key === key)?.name
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)

  function edit(changes: Partial<TaxRateInput>) {
    setForm({ ...form, ...changes })
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }

  async function save() {
    setBusy(true); setErrors({})
    try {
      await request(editing ? `/api/admin/tax-rates/${editing.id}` : '/api/admin/tax-rates', editing ? 'PUT' : 'POST', form)
      toast.success(editing ? 'Tarif disimpan.' : `${form.name} dibuat.`)
      onClose()
    } catch (problem) {
      const field = problem instanceof RequestError ? (problem.data as { field?: keyof TaxRateInput }).field : undefined
      setErrors({ [field ?? 'form']: problem instanceof Error ? problem.message : 'Gagal menyimpan tarif.' })
    } finally { setBusy(false) }
  }

  return <FormSheet open={target !== null} onOpenChange={(open) => { if (!open) onClose() }} dirty={dirty} busy={busy} onSubmit={() => void save()}
    title={editing ? 'Ubah tarif pajak' : 'Tarif pajak baru'} description={editing ? editing.name : 'Persentase pajak dan akun tempat pajaknya dicatat.'}>
    {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
    <Field id="tax-name" label="Nama" error={errors.name}>
      <Input id="tax-name" autoFocus={!editing} value={form.name} maxLength={60} aria-invalid={!!errors.name} onChange={(event) => edit({ name: event.target.value })} />
    </Field>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="tax-code" label="Kode" error={errors.code}>
        <Input id="tax-code" value={form.code} maxLength={20} className="font-mono" aria-invalid={!!errors.code} onChange={(event) => edit({ code: event.target.value })} />
      </Field>
      <Field id="tax-rate" label="Tarif" error={errors.rate} hint="Persen, boleh dua desimal.">
        <NumberInput id="tax-rate" value={form.rate} decimals={2} min={0} max={10_000} suffix="%" aria-invalid={!!errors.rate} onChange={(value) => edit({ rate: value ?? 0 })} />
      </Field>
    </div>
    <Field id="tax-kind" label="Dipakai untuk" error={errors.kind}>
      <Select value={form.kind} onValueChange={(kind) => edit({ kind: kind as TaxRate['kind'] })}>
        <SelectTrigger id="tax-kind" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{(Object.keys(KIND_LABELS) as TaxRate['kind'][]).map((kind) => <SelectItem key={kind} value={kind}>{KIND_LABELS[kind]}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
    {form.kind !== 'input' && <Field id="tax-output-account" label="Akun pajak keluaran" error={errors.outputAccountId} hint={`Kosong memakai akun sistem${system('vat_out') ? `: ${system('vat_out')}` : ''}.`}>
      <Combobox id="tax-output-account" clearable value={picked(form.outputAccountId)} invalid={!!errors.outputAccountId} placeholder="Akun sistem" search={search('liability')}
        onChange={(next) => edit({ outputAccountId: next ? Number(next.value) : null })} />
    </Field>}
    {form.kind !== 'output' && <Field id="tax-input-account" label="Akun pajak masukan" error={errors.inputAccountId} hint={`Kosong memakai akun sistem${system('vat_in') ? `: ${system('vat_in')}` : ''}.`}>
      <Combobox id="tax-input-account" clearable value={picked(form.inputAccountId)} invalid={!!errors.inputAccountId} placeholder="Akun sistem" search={search('asset')}
        onChange={(next) => edit({ inputAccountId: next ? Number(next.value) : null })} />
    </Field>}
    <div className="flex items-center gap-2">
      <Switch id="tax-default" checked={form.isDefault} disabled={editing !== null && !editing.active} onCheckedChange={(isDefault) => edit({ isDefault })} />
      <Label htmlFor="tax-default" className="font-normal">Tarif bawaan untuk dokumen baru</Label>
    </div>
    {errors.isDefault && <p className="text-xs text-destructive">{errors.isDefault}</p>}
  </FormSheet>
}
