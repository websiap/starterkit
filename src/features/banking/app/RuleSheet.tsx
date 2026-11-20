/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, FlaskConical, Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { RequestError, request } from '@/ui/shared'
import { accountOption } from '@/features/ledger/app/account-picker'
import { Field, formatDate, useMoney } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { ContactHit } from '@/features/contacts/contract'
import {
  AMOUNT_OPS, DIRECTION_LABELS, FIELD_LABELS, MAX_CONDITIONS, OP_LABELS, RULE_DIRECTIONS, TEXT_OPS,
  type BankAccountCard, type BankRule, type RuleCondition, type RuleDirection, type RuleMatch, type RulePreview,
} from '../contract'

// Receivables and payables go through payments; money between cash and bank accounts is a transfer.
const NOT_A_COUNTER = new Set(['accounts-receivable', 'accounts-payable', 'cash', 'bank', 'inventory'])
const ALL_ACCOUNTS = 'all'

/** One row of the conditions builder: the text of a text condition, or one or two amounts. */
type Row = { field: RuleCondition['field']; op: RuleCondition['op']; text: string; amount: number | null; amount2: number | null }
type Fields = { name: string; account: string; direction: RuleDirection; match: RuleMatch; rows: Row[]; counter: ComboboxOption | null; contact: ComboboxOption | null; memo: string; autoApply: boolean; active: boolean }

const blankRow = (field: Row['field'] = 'description'): Row => ({ field, op: field === 'amount' ? 'lt' : 'contains', text: '', amount: null, amount2: null })
const toRow = (condition: RuleCondition): Row => condition.field === 'amount'
  ? { field: 'amount', op: condition.op, text: '', amount: condition.value, amount2: condition.value2 }
  : { field: condition.field, op: condition.op, text: condition.value, amount: null, amount2: null }
const toCondition = (row: Row): RuleCondition => row.field === 'amount'
  ? { field: 'amount', op: row.op as 'equals', value: row.amount ?? 0, value2: row.op === 'between' ? row.amount2 : null }
  : { field: row.field, op: row.op as 'contains', value: row.text }

const optionOf = (id: number, name: string): ComboboxOption => { const [code = '', ...rest] = name.split(' '); return { value: String(id), label: rest.join(' '), hint: code } }

/** The form of a bank rule, as a sheet: new (`rule` undefined) or edit. "Coba pada mutasi yang ada" shows what its conditions would catch among the new lines. */
export function RuleSheet({ rule, open, onClose }: { rule?: BankRule; open: boolean; onClose: () => void }) {
  const { decimals, format } = useMoney()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'], enabled: open }).data?.items ?? []
  const banks = useQuery<{ items: BankAccountCard[] }>({ queryKey: ['/api/banking/accounts'], enabled: open }).data?.items ?? []
  const counters = accounts.filter((account) => account.active && account.children === 0 && !NOT_A_COUNTER.has(account.type))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const blank = (): Fields => rule
    ? { name: rule.name, account: rule.account_id === null ? ALL_ACCOUNTS : String(rule.account_id), direction: rule.direction, match: rule.match, rows: rule.conditions.map(toRow),
        counter: optionOf(rule.counter_account_id, rule.counter_account_name), contact: rule.contact_id ? { value: String(rule.contact_id), label: rule.contact_name ?? '' } : null,
        memo: rule.memo, autoApply: rule.auto_apply, active: rule.active }
    : { name: '', account: ALL_ACCOUNTS, direction: 'out', match: 'all', rows: [blankRow()], counter: null, contact: null, memo: '', autoApply: false, active: true }
  const [fields, setFields] = useState<Fields>(blank)
  const [start, setStart] = useState('')
  const [error, setError] = useState<{ field?: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<RulePreview | null>(null)
  const [testing, setTesting] = useState(false)
  useEffect(() => {
    if (!open) return
    const next = blank()
    setFields(next); setStart(JSON.stringify(next)); setError(null); setPreview(null)
  }, [open, rule?.id])

  const set = (patch: Partial<Fields>) => { setFields((current) => ({ ...current, ...patch })); setPreview(null) }
  const setRow = (index: number, patch: Partial<Row>) => set({ rows: fields.rows.map((row, at) => at === index ? { ...row, ...patch } : row) })
  const body = () => ({
    name: fields.name, accountId: fields.account === ALL_ACCOUNTS ? null : Number(fields.account), direction: fields.direction, match: fields.match,
    conditions: fields.rows.map(toCondition), counterAccountId: fields.counter ? Number(fields.counter.value) : null, contactId: fields.contact ? Number(fields.contact.value) : null,
    memo: fields.memo, autoApply: fields.autoApply, active: fields.active,
  })
  const fail = (problem: unknown, fallback: string) => setError({ field: problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined, message: problem instanceof Error ? problem.message : fallback })

  async function test() {
    setTesting(true); setError(null)
    try { setPreview(await request<RulePreview>('/api/bank-rules/preview', 'POST', body())) } catch (problem) { fail(problem, 'Gagal mencoba aturan.') } finally { setTesting(false) }
  }

  async function save() {
    setBusy(true); setError(null)
    try {
      if (rule) await request(`/api/bank-rules/${rule.id}`, 'PUT', body())
      else await request('/api/bank-rules', 'POST', body())
      toast.success(rule ? `Aturan ${fields.name} disimpan.` : `Aturan ${fields.name} dibuat. Ia dijalankan paling akhir; atur urutannya di daftar.`)
      onClose()
    } catch (problem) { fail(problem, 'Gagal menyimpan aturan.') } finally { setBusy(false) }
  }

  const on = (field: string) => error?.field === field ? error.message : undefined
  const known = ['name', 'accountId', 'direction', 'match', 'conditions', 'counterAccountId', 'contactId', 'memo']
  const conditionError = error?.field?.startsWith('conditions') ? error.message : undefined
  const searchContacts = async (q: string): Promise<ComboboxOption[]> =>
    q.trim() ? (await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q })}`)).items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description })) : []

  return <FormSheet open={open} onOpenChange={(next) => { if (!next) onClose() }} dirty={JSON.stringify(fields) !== start} busy={busy} onSubmit={() => void save()} wide
    title={rule ? `Ubah aturan ${rule.name}` : 'Aturan bank baru'}
    description="Mutasi yang cocok dengan syaratnya dikategorikan ke akun yang dipilih. Aturan tidak mencocokkan mutasi dengan dokumen.">
    {error && !known.includes(error.field ?? '') && !error.field?.startsWith('conditions') && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error.message}</AlertDescription></Alert>}
    <Field id="rule-name" label="Nama aturan" error={on('name')}>
      <Input id="rule-name" value={fields.name} maxLength={100} placeholder="Biaya administrasi bank" aria-invalid={!!on('name')} onChange={(event) => set({ name: event.target.value })} />
    </Field>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="rule-account" label="Rekening" error={on('accountId')}>
        <Select value={fields.account} onValueChange={(account) => set({ account })}>
          <SelectTrigger id="rule-account" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_ACCOUNTS}>Semua rekening</SelectItem>
            {banks.filter((account) => account.active).map((account) => <SelectItem key={account.id} value={String(account.id)}>{account.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      <Field id="rule-direction" label="Arah uang" error={on('direction')}>
        <Select value={fields.direction} onValueChange={(direction) => set({ direction: direction as RuleDirection })}>
          <SelectTrigger id="rule-direction" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{RULE_DIRECTIONS.map((direction) => <SelectItem key={direction} value={direction}>{DIRECTION_LABELS[direction]}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
    </div>
    <fieldset className="space-y-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">Syarat</legend>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>Cocok bila</span>
        <Select value={fields.match} onValueChange={(match) => set({ match: match as RuleMatch })}>
          <SelectTrigger aria-label="Semua atau salah satu syarat" size="sm" className="w-auto"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">semua syarat</SelectItem><SelectItem value="any">salah satu syarat</SelectItem></SelectContent>
        </Select>
        <span>terpenuhi.</span>
      </div>
      {fields.rows.map((row, index) => <div key={index} className="space-y-2 rounded-md bg-muted/40 p-2 sm:flex sm:items-start sm:gap-2 sm:space-y-0">
        <div className="flex gap-2">
          <Select value={row.field} onValueChange={(field) => setRow(index, blankRow(field as Row['field']))}>
            <SelectTrigger aria-label={`Bagian mutasi, syarat ${index + 1}`} size="sm" className="w-28"><SelectValue /></SelectTrigger>
            <SelectContent>{(['description', 'reference', 'amount'] as const).map((field) => <SelectItem key={field} value={field}>{FIELD_LABELS[field]}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={row.op} onValueChange={(op) => setRow(index, { op: op as Row['op'] })}>
            <SelectTrigger aria-label={`Perbandingan, syarat ${index + 1}`} size="sm" className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent>{(row.field === 'amount' ? AMOUNT_OPS : TEXT_OPS).map((op) => <SelectItem key={op} value={op}>{OP_LABELS[op]}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {row.field === 'amount' ? <>
            <NumberInput value={row.amount} decimals={decimals} min={0} aria-label={row.op === 'between' ? `Batas bawah, syarat ${index + 1}` : `Jumlah, syarat ${index + 1}`} className="min-w-0 flex-1" onChange={(amount) => setRow(index, { amount })} />
            {row.op === 'between' && <>
              <span className="text-sm text-muted-foreground">sampai</span>
              <NumberInput value={row.amount2} decimals={decimals} min={0} aria-label={`Batas atas, syarat ${index + 1}`} className="min-w-0 flex-1" onChange={(amount2) => setRow(index, { amount2 })} />
            </>}
          </> : <Input value={row.text} maxLength={200} placeholder={row.field === 'description' ? 'BIAYA ADM' : 'Nomor referensi'} aria-label={`Teks pembanding, syarat ${index + 1}`} className="h-8 min-w-0 flex-1" onChange={(event) => setRow(index, { text: event.target.value })} />}
          <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0" aria-label={`Hapus syarat ${index + 1}`} disabled={fields.rows.length === 1} onClick={() => set({ rows: fields.rows.filter((_, at) => at !== index) })}><X /></Button>
        </div>
      </div>)}
      {conditionError && <p className="text-xs text-destructive">{conditionError}</p>}
      {on('conditions') && <p className="text-xs text-destructive">{on('conditions')}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" size="sm" disabled={fields.rows.length >= MAX_CONDITIONS} onClick={() => set({ rows: [...fields.rows, blankRow()] })}><Plus />Tambah syarat</Button>
        <p className="text-xs text-muted-foreground">Teks tidak membedakan huruf besar dan kecil. Jumlah dibaca tanpa tanda.</p>
      </div>
      <div className="space-y-2 border-t pt-3">
        <Button type="button" variant="secondary" size="sm" disabled={testing} onClick={() => void test()}><FlaskConical />Coba pada mutasi yang ada</Button>
        {preview && (preview.total === 0 ? <p className="text-sm text-muted-foreground">Tidak ada mutasi berstatus Baru yang cocok.</p> : <div className="space-y-1 text-sm">
          <p className="font-medium">{preview.total} mutasi Baru cocok{preview.total > preview.lines.length ? `, ${preview.lines.length} terbaru:` : ':'}</p>
          <ul className="divide-y rounded-md border">
            {preview.lines.map((line) => <li key={line.id} className="flex items-start justify-between gap-3 px-2 py-1.5">
              <span className="min-w-0"><span className="block truncate">{line.description}</span><span className="block truncate text-xs text-muted-foreground">{formatDate(line.date)} · {line.account_name}</span></span>
              <span className={`shrink-0 tabular-nums ${line.amount > 0 ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>{line.amount < 0 ? `−${format(-line.amount)}` : `+${format(line.amount)}`}</span>
            </li>)}
          </ul>
          <p className="text-xs text-muted-foreground">Aturan di atasnya dijalankan lebih dulu dan bisa mengambil sebagian mutasi ini.</p>
        </div>)}
      </div>
    </fieldset>
    <Field id="rule-counter" label="Kategorikan ke akun" error={on('counterAccountId')} hint="Akun pendapatan, beban, atau lainnya. Piutang, utang, kas, dan bank tidak bisa dipakai.">
      <Combobox id="rule-counter" value={fields.counter} onChange={(counter) => set({ counter })} placeholder="Pilih akun" invalid={!!on('counterAccountId')}
        search={async (q) => counters.filter((account) => !q.trim() || `${account.code} ${account.name}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 60).map(accountOption)} />
    </Field>
    <Field id="rule-contact" label="Kontak (opsional)" error={on('contactId')}>
      <Combobox id="rule-contact" value={fields.contact} onChange={(contact) => set({ contact })} clearable placeholder="Cari pelanggan atau pemasok" invalid={!!on('contactId')} search={searchContacts} />
    </Field>
    <Field id="rule-memo" label="Keterangan transaksi (opsional)" error={on('memo')} hint="Kosongkan untuk memakai keterangan dari mutasi.">
      <Textarea id="rule-memo" value={fields.memo} maxLength={500} rows={2} onChange={(event) => set({ memo: event.target.value })} />
    </Field>
    <div className="space-y-3 rounded-lg border p-3">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-0.5"><Label htmlFor="rule-auto">Terapkan otomatis saat tempel mutasi</Label><p className="text-xs text-muted-foreground">Tanpa ini, aturan hanya jalan lewat "Terapkan aturan" di tab Mutasi bank.</p></div>
        <Switch id="rule-auto" checked={fields.autoApply} onCheckedChange={(autoApply) => set({ autoApply })} />
      </div>
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-0.5"><Label htmlFor="rule-active">Aktif</Label><p className="text-xs text-muted-foreground">Aturan nonaktif dilewati.</p></div>
        <Switch id="rule-active" checked={fields.active} onCheckedChange={(active) => set({ active })} />
      </div>
    </div>
  </FormSheet>
}
