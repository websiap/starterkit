/** @jsxImportSource react */
import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormPage, type FormAction } from '@/ui/FormPage'
import { LineEditor, type LineColumn, type LineRow, type PasteTarget } from '@/ui/line-editor/LineEditor'
import { NumberInput } from '@/ui/NumberInput'
import { parseNumber } from '@/ui/number'
import { RequestError, request } from '@/ui/shared'
import { useSiteTitle } from '@/ui/site'
import { cn } from '@/ui/utils'
import type { Account, Journal, JournalInput, JournalStatus as Status } from '../contract'
import { AccountSheet, type AccountTarget } from './AccountSheet'
import { accountOption, useAccountPicker } from './account-picker'
import { JournalStatus } from './JournalDrawer'
import { printJournal } from './journal-print'
import { Field, formatDate, useBooksState, useMoney } from './ui'

type Row = LineRow & { account: ComboboxOption | null; memo: string; debit: number | null; credit: number | null }
type Header = { number: string; date: string; reference: string; memo: string }
type Errors = Partial<Record<keyof Header | 'form' | 'lines', string>>

let nextKey = 0
const newRow = (): Row => ({ key: `row-${++nextKey}`, account: null, memo: '', debit: null, credit: null })
const rowsOf = (journal: Journal | undefined): Row[] => journal
  ? journal.lines.map((line) => ({ ...newRow(), account: accountOption({ id: line.account_id, code: line.account_code, name: line.account_name, type: 'asset' }), memo: line.memo, debit: line.debit || null, credit: line.credit || null }))
  : []
const isEmpty = (row: Row) => !row.account && !row.memo && !row.debit && !row.credit
const snapshot = (header: Header, rows: Row[]) => JSON.stringify([header, rows.filter((row) => !isEmpty(row)).map(({ account, memo, debit, credit }) => [account?.value, memo, debit, credit])])

/**
 * The journal form page: new (`journal` undefined; `copy` prefills a duplicate) or edit. "Simpan" posts, "Simpan draf"
 * keeps it without entries. Lines can be pasted from a sheet (akun, keterangan, debit, kredit).
 */
export function JournalForm({ journal, copy }: { journal?: Journal; copy?: Journal }) {
  const navigate = useNavigate()
  const business = useSiteTitle()
  const { data: books } = useBooksState()
  const { decimals, format } = useMoney()
  const picker = useAccountPicker()
  const source = journal ?? copy
  const initialHeader: Header = { number: journal?.number ?? '', date: journal?.date ?? books?.today ?? '', reference: source?.reference ?? '', memo: source?.memo ?? '' }
  const [header, setHeader] = useState<Header>(initialHeader)
  const [rows, setRows] = useState<Row[]>(() => rowsOf(source))
  const [saved, setSaved] = useState(() => snapshot(initialHeader, rowsOf(source)))
  const [errors, setErrors] = useState<Errors>({})
  const [lineErrors, setLineErrors] = useState<Map<string, string>>(new Map())
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState<AccountTarget | null>(null)
  const pendingCreate = useRef<((option: ComboboxOption | null) => void) | null>(null)

  const filled = rows.filter((row) => !isEmpty(row))
  const debit = filled.reduce((sum, row) => sum + (row.debit ?? 0), 0)
  const credit = filled.reduce((sum, row) => sum + (row.credit ?? 0), 0)
  const dirty = snapshot(header, rows) !== saved

  function edit(changes: Partial<Header>) {
    setHeader({ ...header, ...changes })
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }

  function changeRows(next: Row[]) {
    setRows(next)
    if (lineErrors.size) {
      const changed = new Set(next.filter((row, i) => rows[i] !== row).map((row) => row.key))
      setLineErrors(new Map([...lineErrors].filter(([key]) => !changed.has(key))))
    }
  }

  function createAccount(text: string) {
    return new Promise<ComboboxOption | null>((resolve) => {
      pendingCreate.current = resolve
      setCreating({ name: text })
    })
  }

  function pasteRows(cells: string[][], at: PasteTarget) {
    const next = [...rows]
    const unknown: string[] = []
    cells.forEach((values, offset) => {
      const index = at.row + offset
      const row = { ...(next[index] ?? newRow()) }
      values.forEach((text, i) => {
        const column = at.column + i
        if (column === 0 && text.trim()) {
          const account = picker.find(text)
          if (account) row.account = accountOption(account)
          else unknown.push(text.trim())
        }
        if (column === 1) row.memo = text.trim()
        if (column === 2 || column === 3) {
          const parsed = parseNumber(text, { decimals })
          if (parsed.ok) row[column === 2 ? 'debit' : 'credit'] = parsed.value && parsed.value > 0 ? parsed.value : null
        }
      })
      next[index] = row
    })
    changeRows(next)
    if (unknown.length) toast.warning(`Akun tidak ditemukan: ${[...new Set(unknown)].slice(0, 5).join(', ')}. Pilih manual di baris itu.`)
  }

  const columns: LineColumn<Row>[] = useMemo(() => [
    { id: 'account', header: 'Akun', width: 'minmax(14rem, 2fr)', wideOnCard: true, cell: (row, update) =>
      <Combobox value={row.account} onChange={(account) => update({ account })} search={picker.search} placeholder="Pilih akun" aria-label="Akun"
        createLabel="Buat akun" onCreate={createAccount} invalid={lineErrors.has(row.key) && !row.account} /> },
    { id: 'memo', header: 'Keterangan', width: 'minmax(10rem, 1.5fr)', wideOnCard: true, cell: (row, update) =>
      <Input value={row.memo} maxLength={500} aria-label="Keterangan baris" onChange={(event) => update({ memo: event.target.value })} /> },
    { id: 'debit', header: 'Debit', width: '9.5rem', align: 'right', cell: (row, update) =>
      <NumberInput value={row.debit} decimals={decimals} min={0} aria-label="Debit" inputClassName="text-right"
        onChange={(value) => update(value ? { debit: value, credit: null } : { debit: null })} /> },
    { id: 'credit', header: 'Kredit', width: '9.5rem', align: 'right', cell: (row, update) =>
      <NumberInput value={row.credit} decimals={decimals} min={0} aria-label="Kredit" inputClassName="text-right"
        onChange={(value) => update(value ? { credit: value, debit: null } : { credit: null })} /> },
  ], [decimals, lineErrors, picker.search])

  async function save(status: Status, after: 'view' | 'new' | 'print', leave: (go: () => void) => void) {
    const missing = filled.filter((row) => !row.account)
    if (missing.length) {
      setLineErrors(new Map(missing.map((row) => [row.key, 'Pilih akun.'])))
      setErrors({ lines: 'Pilih akun di baris yang ditandai.' })
      return
    }
    const input: JournalInput = {
      ...header, status, ...(journal ? { version: journal.version } : {}),
      lines: filled.map((row) => ({ accountId: Number(row.account!.value), debit: row.debit ?? 0, credit: row.credit ?? 0, memo: row.memo })),
    }
    setBusy(true); setErrors({}); setLineErrors(new Map())
    try {
      const { journal: result } = journal
        ? await request<{ journal: Journal }>(`/api/ledger/journals/${journal.id}`, 'PUT', input)
        : await request<{ journal: Journal }>('/api/ledger/journals', 'POST', input)
      toast.success(`${result.number} ${status === 'posted' ? 'diposting' : 'disimpan sebagai draf'}.`)
      if (after === 'print') { try { printJournal(result, business, format, formatDate) } catch (problem) { toast.error(problem instanceof Error ? problem.message : 'Gagal mencetak.') } }
      if (after === 'new') {
        const fresh: Header = { number: '', date: header.date, reference: '', memo: '' }
        setHeader(fresh); setRows([]); setSaved(snapshot(fresh, []))
        leave(() => navigate('/app/journals/new', { replace: true }))
      } else leave(() => navigate(`/app/journals?view=${result.id}`))
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : 'Gagal menyimpan jurnal.'
      const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
      const line = field && /^lines\.(\d+)/.exec(field)
      if (line) {
        const row = filled[Number(line[1])]
        if (row) setLineErrors(new Map([[row.key, message]]))
        setErrors({ lines: `Baris ${Number(line[1]) + 1}: ${message}` })
      } else if (field === 'number' || field === 'date' || field === 'reference' || field === 'memo' || field === 'lines') setErrors({ [field]: message })
      else setErrors({ form: message })
    } finally { setBusy(false) }
  }

  const postedAlready = journal?.status === 'posted'
  const actions: FormAction[] = [
    { id: 'post', label: postedAlready ? 'Simpan' : 'Simpan & posting', primary: true },
    { id: 'draft', label: postedAlready ? 'Jadikan draf' : 'Simpan draf', secondary: true },
    { id: 'post-new', label: 'Simpan & buat baru' },
    { id: 'post-print', label: 'Simpan & cetak' },
  ]

  return <>
    <FormPage title={journal ? `Ubah ${journal.number}` : copy ? `Duplikat ${copy.number}` : 'Jurnal umum baru'}
      description="Catat transaksi langsung ke akun. Total debit harus sama dengan total kredit untuk diposting."
      back={{ to: '/app/journals', label: 'Jurnal umum' }} dirty={dirty} busy={busy} actions={actions}
      status={journal && <JournalStatus status={journal.status} />}
      onCancel={() => navigate(journal ? `/app/journals?view=${journal.id}` : '/app/journals')}
      onAction={(id, leave) => void save(id === 'draft' ? 'draft' : 'posted', id === 'post-new' ? 'new' : id === 'post-print' ? 'print' : 'view', leave)}>
      {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field id="journal-date" label="Tanggal" error={errors.date}>
          <Input id="journal-date" type="date" value={header.date} aria-invalid={!!errors.date} onChange={(event) => edit({ date: event.target.value })} />
        </Field>
        <Field id="journal-number" label="Nomor" error={errors.number} hint={journal ? undefined : 'Kosongkan untuk nomor otomatis.'}>
          <Input id="journal-number" value={header.number} maxLength={30} placeholder="Otomatis" aria-invalid={!!errors.number} onChange={(event) => edit({ number: event.target.value })} />
        </Field>
        <Field id="journal-reference" label="Referensi (opsional)" error={errors.reference}>
          <Input id="journal-reference" value={header.reference} maxLength={100} placeholder="No. bukti, nota" onChange={(event) => edit({ reference: event.target.value })} />
        </Field>
      </div>
      <Field id="journal-memo" label="Keterangan (opsional)" error={errors.memo}>
        <Textarea id="journal-memo" rows={2} maxLength={1000} value={header.memo} onChange={(event) => edit({ memo: event.target.value })} />
      </Field>
      <div className="space-y-2">
        <LineEditor rows={rows} onChange={changeRows} columns={columns} newRow={newRow} minRows={2} onPasteRows={pasteRows} invalid={new Set(lineErrors.keys())}
          footer={<dl className="grid w-full max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1 pt-2 text-sm">
            <dt className="text-muted-foreground">Total debit</dt><dd className="text-right tabular-nums">{format(debit)}</dd>
            <dt className="text-muted-foreground">Total kredit</dt><dd className="text-right tabular-nums">{format(credit)}</dd>
            <dt className={cn('font-medium', debit !== credit && 'text-destructive')}>Selisih</dt>
            <dd className={cn('text-right font-medium tabular-nums', debit !== credit && 'text-destructive')}>{format(Math.abs(debit - credit))}</dd>
          </dl>} />
        {errors.lines ? <p className="text-sm text-destructive">{errors.lines}</p>
          : <p className="text-xs text-muted-foreground">Tempel baris dari spreadsheet dengan urutan kolom: akun (kode atau nama), keterangan, debit, kredit.</p>}
      </div>
    </FormPage>
    <AccountSheet target={creating} accounts={picker.accounts}
      onSaved={(account: Account) => { pendingCreate.current?.(accountOption(account)); pendingCreate.current = null }}
      onClose={() => { pendingCreate.current?.(null); pendingCreate.current = null; setCreating(null) }} />
  </>
}
