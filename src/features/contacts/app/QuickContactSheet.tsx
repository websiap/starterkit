/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { FormSheet } from '@/ui/FormSheet'
import { RequestError, request } from '@/ui/shared'
import { Field } from '@/features/ledger/app/ui'
import { CONTACT_KINDS, type Contact, type ContactKind } from '../contract'

/**
 * Creates a contact from just a name and a phone, for a picker that found nobody (`onCreate` of a Combobox).
 * Everything else can be filled in later from the contacts page. `initialName` is what was typed in the picker.
 */
export function QuickContactSheet({ kind, open, initialName = '', onClose, onCreated }: {
  kind: ContactKind
  open: boolean
  initialName?: string
  onClose: () => void
  onCreated: (contact: Contact) => void
}) {
  const [name, setName] = useState(initialName)
  const [phone, setPhone] = useState('')
  const [error, setError] = useState<{ field?: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setName(initialName); setPhone(''); setError(null) } }, [open, initialName])
  const label = CONTACT_KINDS[kind].label

  async function save() {
    setBusy(true); setError(null)
    try {
      const { contact } = await request<{ contact: Contact }>('/api/contacts', 'POST', { kind, displayName: name, phone })
      toast.success(`${label} ${contact.display_name} dibuat.`)
      onCreated(contact)
      onClose()
    } catch (problem) {
      setError({ field: problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined, message: problem instanceof Error ? problem.message : 'Gagal menyimpan kontak.' })
    } finally { setBusy(false) }
  }

  const on = (field: string) => error?.field === field ? error.message : undefined
  return <FormSheet open={open} onOpenChange={(next) => { if (!next) onClose() }} dirty={name !== initialName || phone !== ''} busy={busy} onSubmit={() => void save()}
    title={`${label} baru`} description="Cukup nama dulu. Lengkapi alamat, pajak, dan lainnya nanti dari halaman kontak.">
    {error && !error.field && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error.message}</AlertDescription></Alert>}
    <Field id="quick-contact-name" label="Nama tampilan" error={on('displayName')}>
      <Input id="quick-contact-name" autoFocus value={name} maxLength={120} aria-invalid={!!on('displayName')} onChange={(event) => setName(event.target.value)} />
    </Field>
    <Field id="quick-contact-phone" label="Telepon (opsional)" error={on('phone')}>
      <Input id="quick-contact-phone" type="tel" inputMode="tel" value={phone} maxLength={25} aria-invalid={!!on('phone')} onChange={(event) => setPhone(event.target.value)} />
    </Field>
  </FormSheet>
}
