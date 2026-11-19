/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { RequestError, request } from '@/ui/shared'
import { Field, formatDate, useBooksState } from '@/features/ledger/app/ui'
import { CONTACT_KINDS, type Contact, type ContactHit, type ContactInput, type ContactKind } from '../contract'

type Errors = Partial<Record<keyof ContactInput | 'form', string>>

/** What the sheet edits: a contact, or a new one of a kind (optionally with a name already typed). */
export type ContactTarget = { contact: Contact } | { kind: ContactKind; name?: string; phone?: string }

const BASE = '__base'

const emptyForm = (target: ContactTarget): ContactInput => {
  if ('contact' in target) {
    const c = target.contact
    return {
      kind: c.kind, displayName: c.display_name, companyName: c.company_name, personName: c.person_name, email: c.email, phone: c.phone, whatsapp: c.whatsapp, npwp: c.npwp,
      billingAddress: c.billing_address, shippingAddress: c.shipping_address, paymentTermsDays: c.payment_terms_days, currencyCode: c.currency_code, creditLimit: c.credit_limit, notes: c.notes, pairId: c.pair_id,
      openingBalance: c.opening_balance || null,
    }
  }
  return { kind: target.kind, displayName: target.name ?? '', companyName: '', personName: '', email: '', phone: target.phone ?? '', whatsapp: '', npwp: '', billingAddress: '', shippingAddress: '',
    paymentTermsDays: 0, currencyCode: null, creditLimit: null, notes: '', pairId: null, openingBalance: null }
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="space-y-4">
    <h3 className="border-b pb-1 text-sm font-semibold">{title}</h3>
    {children}
  </section>
}

/** The contact form in a sheet, with sections (Profil, Alamat, Pajak, Pembayaran). `onSaved` gets the saved contact. */
export function ContactSheet({ target, onClose, onSaved }: { target: ContactTarget | null; onClose: () => void; onSaved?: (contact: Contact) => void }) {
  const editing = target && 'contact' in target ? target.contact : null
  const [form, setForm] = useState<ContactInput>(() => emptyForm(target ?? { kind: 'customer' }))
  const [initial, setInitial] = useState(form)
  const [pairLabel, setPairLabel] = useState<string | null>(null)
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const { data: books } = useBooksState()
  const base = books?.books?.base_currency
  const decimals = books?.currencies.find((currency) => currency.code === base)?.precision ?? 0

  useEffect(() => {
    if (!target) return
    const next = emptyForm(target)
    setForm(next); setInitial(next); setErrors({})
    setPairLabel('contact' in target ? target.contact.pair_name : null)
    // Only when another record is opened: a refetch must not reset what is being typed.
  }, [target])

  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  const otherKind: ContactKind = form.kind === 'customer' ? 'vendor' : 'customer'
  const kind = CONTACT_KINDS[form.kind]

  function edit(changes: Partial<ContactInput>) {
    setForm({ ...form, ...changes })
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))))
  }
  const text = (field: 'displayName' | 'companyName' | 'personName' | 'email' | 'phone' | 'whatsapp' | 'npwp', props: { maxLength: number; type?: string; inputMode?: 'tel' | 'numeric' | 'email' }) =>
    <Input id={`contact-${field}`} value={form[field]} aria-invalid={!!errors[field]} onChange={(event) => edit({ [field]: event.target.value })} {...props} />

  async function searchPair(query: string): Promise<ComboboxOption[]> {
    const { items } = await request<{ items: ContactHit[] }>(`/api/contacts/search?${new URLSearchParams({ q: query, kind: otherKind })}`)
    return items.map((hit) => ({ value: String(hit.id), label: hit.label, description: hit.description }))
  }

  async function save() {
    setBusy(true); setErrors({})
    try {
      const result = editing
        ? await request<{ contact: Contact }>(`/api/contacts/${editing.id}`, 'PUT', { ...form, openingBalance: form.openingBalance ?? 0, version: editing.version })
        : await request<{ contact: Contact }>('/api/contacts', 'POST', form)
      toast.success(editing ? 'Kontak disimpan.' : `${kind.label} ${result.contact.display_name} dibuat.`)
      onSaved?.(result.contact)
      onClose()
    } catch (problem) {
      const field = problem instanceof RequestError ? (problem.data as { field?: keyof ContactInput }).field : undefined
      setErrors({ [field ?? 'form']: problem instanceof Error ? problem.message : 'Gagal menyimpan kontak.' })
    } finally { setBusy(false) }
  }

  return <FormSheet open={target !== null} onOpenChange={(open) => { if (!open) onClose() }} dirty={dirty} busy={busy} onSubmit={() => void save()} wide
    title={editing ? `Ubah ${kind.label.toLowerCase()}` : `${kind.label} baru`}
    description={editing ? editing.display_name : `Tambahkan ${kind.label.toLowerCase()} ke daftar kontak.`}>
    {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}

    <Section title="Profil">
      <Field id="contact-displayName" label="Nama tampilan" error={errors.displayName} hint="Nama yang muncul di faktur dan daftar. Harus unik.">
        {text('displayName', { maxLength: 120 })}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="contact-companyName" label="Perusahaan (opsional)" error={errors.companyName}>{text('companyName', { maxLength: 120 })}</Field>
        <Field id="contact-personName" label="Nama kontak (opsional)" error={errors.personName}>{text('personName', { maxLength: 120 })}</Field>
        <Field id="contact-email" label="Email" error={errors.email}>{text('email', { maxLength: 120, inputMode: 'email' })}</Field>
        <Field id="contact-phone" label="Telepon" error={errors.phone}>{text('phone', { maxLength: 25, type: 'tel', inputMode: 'tel' })}</Field>
        <Field id="contact-whatsapp" label="WhatsApp" error={errors.whatsapp}>{text('whatsapp', { maxLength: 25, type: 'tel', inputMode: 'tel' })}</Field>
      </div>
      <Field id="contact-pair" label={`Juga ${CONTACT_KINDS[otherKind].label.toLowerCase()}? (opsional)`} error={errors.pairId}
        hint={`Hubungkan dengan kontak ${CONTACT_KINDS[otherKind].label.toLowerCase()} untuk usaha yang sama.`}>
        <Combobox id="contact-pair" clearable invalid={!!errors.pairId} placeholder="Tidak ada" search={searchPair}
          value={form.pairId !== null ? { value: String(form.pairId), label: pairLabel ?? `#${form.pairId}` } : null}
          onChange={(option) => { setPairLabel(option?.label ?? null); edit({ pairId: option ? Number(option.value) : null }) }} />
      </Field>
    </Section>

    <Section title="Alamat">
      <Field id="contact-billingAddress" label="Alamat penagihan" error={errors.billingAddress}>
        <Textarea id="contact-billingAddress" rows={3} maxLength={500} value={form.billingAddress} onChange={(event) => edit({ billingAddress: event.target.value })} />
      </Field>
      <Field id="contact-shippingAddress" label="Alamat pengiriman" error={errors.shippingAddress}>
        <Textarea id="contact-shippingAddress" rows={3} maxLength={500} value={form.shippingAddress} onChange={(event) => edit({ shippingAddress: event.target.value })} />
      </Field>
    </Section>

    <Section title="Pajak">
      <Field id="contact-npwp" label="NPWP" error={errors.npwp} hint="15 atau 16 angka; titik dan strip boleh.">
        {text('npwp', { maxLength: 24, inputMode: 'numeric' })}
      </Field>
    </Section>

    <Section title="Saldo awal">
      <Field id="contact-opening" label={form.kind === 'customer' ? 'Piutang awal (opsional)' : 'Utang awal (opsional)'} error={errors.openingBalance}
        hint={`${form.kind === 'customer' ? 'Yang masih harus dibayar pelanggan ini' : 'Yang masih harus Anda bayar ke pemasok ini'}${books?.books ? ` per ${formatDate(books.books.books_start_date)}` : ''}. Dicatat di jurnal saldo awal.`}>
        <NumberInput id="contact-opening" value={form.openingBalance ?? null} decimals={decimals} min={0} prefix={base} aria-invalid={!!errors.openingBalance}
          onChange={(value) => edit({ openingBalance: value })} />
      </Field>
    </Section>

    <Section title="Pembayaran">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="contact-terms" label="Termin (hari)" error={errors.paymentTermsDays} hint="0 berarti tunai.">
          <NumberInput id="contact-terms" value={form.paymentTermsDays} min={0} max={365} suffix="hari" aria-invalid={!!errors.paymentTermsDays}
            onChange={(value) => edit({ paymentTermsDays: value ?? 0 })} />
        </Field>
        <Field id="contact-credit" label="Batas kredit (opsional)" error={errors.creditLimit}>
          <NumberInput id="contact-credit" value={form.creditLimit} decimals={decimals} min={0} prefix={base} aria-invalid={!!errors.creditLimit}
            onChange={(value) => edit({ creditLimit: value })} />
        </Field>
        <Field id="contact-currency" label="Mata uang" error={errors.currencyCode} hint="Kosong berarti mata uang dasar.">
          <Select value={form.currencyCode ?? BASE} onValueChange={(value) => edit({ currencyCode: value === BASE ? null : value })}>
            <SelectTrigger id="contact-currency" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={BASE}>Mata uang dasar{base ? ` (${base})` : ''}</SelectItem>
              {books?.currencies.filter((currency) => currency.active && currency.code !== base).map((currency) =>
                <SelectItem key={currency.code} value={currency.code}>{currency.code} · {currency.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Field id="contact-notes" label="Catatan (opsional)" error={errors.notes}>
        <Textarea id="contact-notes" rows={3} maxLength={1000} value={form.notes} onChange={(event) => edit({ notes: event.target.value })} />
      </Field>
    </Section>
  </FormSheet>
}
