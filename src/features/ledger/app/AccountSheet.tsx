/** @jsxImportSource react */
import { useEffect, useMemo, useState } from 'react'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormSheet } from '@/ui/FormSheet'
import { RequestError, request } from '@/ui/shared'
import { ACCOUNT_TYPES, accountType, ROOT_LABELS } from '../account-types'
import { descendantIds, ROOT_ORDER } from '../account-tree'
import type { Account, AccountInput } from '../contract'
import { Field } from './ui'

type Form = AccountInput
type Errors = Partial<Record<keyof Form | 'form', string>>

/** What the sheet edits: an account, or a new one (optionally under a parent, of a type). */
export type AccountTarget = { account: Account } | { parentId?: number | null; type?: string; name?: string }

const emptyForm = (target: AccountTarget, accounts: readonly Account[]): Form => {
  if ('account' in target) {
    const { code, name, type, parent_id, description } = target.account
    return { code, name, type, parentId: parent_id, description }
  }
  const parent = accounts.find((account) => account.id === target.parentId)
  return { code: '', name: target.name ?? '', type: target.type ?? parent?.type ?? 'expense', parentId: parent?.id ?? null, description: '' }
}

const optionOf = (account: Account): ComboboxOption => ({ value: String(account.id), label: account.name, hint: account.code })

/** The account form in a sheet: new (`target` without `account`) or edit. `onSaved` gets the saved account. */
export function AccountSheet({ target, accounts, onClose, onSaved }: {
  target: AccountTarget | null
  accounts: readonly Account[]
  onClose: () => void
  onSaved?: (account: Account) => void
}) {
  const editing = target && 'account' in target ? target.account : null
  const [form, setForm] = useState<Form>(() => emptyForm(target ?? {}, accounts))
  const [initial, setInitial] = useState(form)
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!target) return
    const next = emptyForm(target, accounts)
    setForm(next); setInitial(next); setErrors({})
    // Only when another record is opened: the list refetching must not reset what is being typed.
  }, [target])

  const root = accountType(form.type)?.root
  const excluded = useMemo(() => editing ? descendantIds(accounts, editing.id) : new Set<number>(), [accounts, editing])
  const parents = accounts.filter((account) => accountType(account.type)?.root === root && !excluded.has(account.id))
  const parent = accounts.find((account) => account.id === form.parentId) ?? null
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  const system = !!editing?.system_key
  const lockedRoot = !!editing && (editing.entries > 0 || editing.children > 0)

  async function searchParents(query: string): Promise<ComboboxOption[]> {
    const words = query.toLowerCase()
    return parents.filter((account) => `${account.code} ${account.name}`.toLowerCase().includes(words)).slice(0, 50)
      .map((account) => ({ ...optionOf(account), disabled: account.entries > 0, description: account.entries > 0 ? 'Sudah punya transaksi' : undefined }))
  }

  /** Changes fields and clears their errors from the last save. */
  function edit(changes: Partial<Form>) {
    setForm({ ...form, ...changes })
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }

  function changeType(type: string) {
    const sameRoot = accountType(type)?.root === root
    edit({ type, parentId: sameRoot ? form.parentId : null })
  }

  async function save() {
    setBusy(true); setErrors({})
    try {
      const result = editing
        ? await request<{ account: Account }>(`/api/ledger/accounts/${editing.id}`, 'PUT', { ...form, version: editing.version })
        : await request<{ account: Account }>('/api/ledger/accounts', 'POST', form)
      toast.success(editing ? 'Akun disimpan.' : `Akun ${result.account.code} dibuat.`)
      onSaved?.(result.account)
      onClose()
    } catch (problem) {
      const field = problem instanceof RequestError ? (problem.data as { field?: keyof Form }).field : undefined
      setErrors({ [field ?? 'form']: problem instanceof Error ? problem.message : 'Gagal menyimpan akun.' })
    } finally { setBusy(false) }
  }

  return <FormSheet open={target !== null} onOpenChange={(open) => { if (!open) onClose() }} dirty={dirty} busy={busy} onSubmit={() => void save()}
    title={editing ? `Ubah akun ${editing.code}` : 'Akun baru'}
    description={editing ? editing.name : 'Tambahkan akun ke daftar akun. Kode harus unik.'}>
    {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
    <Field id="account-type" label="Tipe akun" error={errors.type}
      hint={system ? 'Akun sistem: tipenya tetap.' : lockedRoot ? 'Tipe hanya bisa diganti dalam kelompok yang sama.' : 'Menentukan letak akun di laporan.'}>
      <Select value={form.type} onValueChange={changeType} disabled={system}>
        <SelectTrigger id="account-type" className="w-full" aria-invalid={!!errors.type}><SelectValue /></SelectTrigger>
        <SelectContent>
          {ROOT_ORDER.map((group) => <SelectGroup key={group}>
            <SelectLabel>{ROOT_LABELS[group]}</SelectLabel>
            {ACCOUNT_TYPES.filter((type) => type.root === group).map((type) =>
              <SelectItem key={type.key} value={type.key} disabled={lockedRoot && type.root !== accountType(editing!.type)?.root}>{type.label}</SelectItem>)}
          </SelectGroup>)}
        </SelectContent>
      </Select>
    </Field>
    <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
      <Field id="account-code" label="Kode" error={errors.code}>
        <Input id="account-code" autoFocus={!editing} value={form.code} maxLength={20} aria-invalid={!!errors.code} className="font-mono"
          onChange={(event) => edit({ code: event.target.value })} />
      </Field>
      <Field id="account-name" label="Nama" error={errors.name}>
        <Input id="account-name" value={form.name} maxLength={120} aria-invalid={!!errors.name} onChange={(event) => edit({ name: event.target.value })} />
      </Field>
    </div>
    <Field id="account-parent" label="Akun induk (opsional)" error={errors.parentId} hint="Sub-akun dijumlahkan ke induknya di laporan. Akun induk tidak dipakai untuk transaksi.">
      <Combobox id="account-parent" value={parent ? optionOf(parent) : null} clearable invalid={!!errors.parentId} placeholder="Tanpa induk"
        search={searchParents} onChange={(option) => edit({ parentId: option ? Number(option.value) : null })} />
    </Field>
    <Field id="account-description" label="Keterangan (opsional)" error={errors.description}>
      <Textarea id="account-description" rows={3} maxLength={500} value={form.description} onChange={(event) => edit({ description: event.target.value })} />
    </Field>
  </FormSheet>
}
