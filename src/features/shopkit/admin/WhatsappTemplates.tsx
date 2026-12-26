/** @jsxImportSource react */
// Pengaturan > Template WhatsApp (`/admin/store/whatsapp`): named messages staff open in WhatsApp from an order, with
// the same {{ variables }} as emails.
import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2, MessageCircle, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { orderVariableNames } from '@/features/shopkit/email-templates'
import { WHATSAPP_LIMITS, type WhatsappTemplate } from '@/features/shopkit/whatsapp'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { getPublicSettings } from '@/ui/site'
import { request, RequestError } from '@/ui/shared'
import { SectionNav, SETTINGS_LINKS } from './SectionNav'

const API = '/api/admin/shopkit/whatsapp-templates'

export default function WhatsappTemplates() {
  const { data } = useQuery<WhatsappTemplate[]>({ queryKey: [API] })
  const [editing, setEditing] = useState<WhatsappTemplate | 'new' | null>(null)
  const [deleting, setDeleting] = useState<WhatsappTemplate | null>(null)
  return <div className="space-y-6">
    <PageHeader title="Template WhatsApp" description="Pesan siap kirim yang dibuka di WhatsApp dari halaman order, ke pembeli atau dropshipper."
      actions={<Button onClick={() => setEditing('new')}><Plus />Tambah Template</Button>} />
    <SectionNav links={SETTINGS_LINKS} label="Pengaturan" />
    {!data ? <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
      : data.length === 0 ? <EmptyState title="Belum ada template" description="Tambahkan pesan yang sering kamu kirim ke pembeli." />
        : <ul className="grid gap-3 md:grid-cols-2">{data.map((t) => <li key={t.id} className="flex flex-col rounded-xl border bg-card p-4">
          <div className="flex items-start justify-between gap-2">
            <p className="flex items-center gap-2 font-medium"><MessageCircle className="size-4 text-primary" />{t.name}</p>
            <div className="flex shrink-0">
              <Button variant="ghost" size="icon" className="size-8" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}><Pencil /></Button>
              <Button variant="ghost" size="icon" className="size-8 text-destructive hover:text-destructive" aria-label={`Hapus ${t.name}`} onClick={() => setDeleting(t)}><Trash2 /></Button>
            </div>
          </div>
          <p className="mt-2 line-clamp-5 whitespace-pre-line text-sm text-muted-foreground">{t.body}</p>
        </li>)}</ul>}
    {editing && <TemplateForm template={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    <ConfirmDialog open={!!deleting} onOpenChange={(open) => { if (!open) setDeleting(null) }} destructive confirmLabel="Hapus"
      title={`Hapus template ${deleting?.name ?? ''}?`} description="Template ini hilang dari pilihan WhatsApp di halaman order."
      onConfirm={async () => { await request(`${API}/${deleting!.id}`, 'DELETE'); toast.success('Template dihapus.') }} />
  </div>
}

function TemplateForm({ template, onClose }: { template: WhatsappTemplate | null; onClose: () => void }) {
  const [name, setName] = useState(template?.name ?? '')
  const [body, setBody] = useState(template?.body ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const insert = (v: string) => {
    const token = `{{ ${v} }}`, el = ref.current
    const start = el?.selectionStart ?? body.length, end = el?.selectionEnd ?? body.length
    setBody(body.slice(0, start) + token + body.slice(end))
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + token.length, start + token.length) })
  }
  async function submit() {
    setBusy(true); setErrors({})
    try {
      await request(template ? `${API}/${template.id}` : API, template ? 'PUT' : 'POST', { name, body })
      toast.success(template ? 'Template disimpan.' : 'Template ditambahkan.')
      onClose()
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) setErrors(fields)
      toast.error(fields ? 'Periksa isian yang ditandai.' : failure instanceof Error ? failure.message : 'Gagal menyimpan template.')
    } finally { setBusy(false) }
  }
  return <FormSheet open onOpenChange={(open) => { if (!open) onClose() }} title={template ? 'Edit Template WhatsApp' : 'Tambah Template WhatsApp'} wide
    dirty={name !== (template?.name ?? '') || body !== (template?.body ?? '')} busy={busy} onSubmit={() => void submit()}>
    <div className="space-y-1.5">
      <Label htmlFor="wa-name">Nama template</Label>
      <Input id="wa-name" maxLength={WHATSAPP_LIMITS.name} value={name} aria-invalid={!!errors.name} onChange={(e) => setName(e.target.value)} />
      {errors.name && <p className="text-xs text-destructive">{errors.name}</p>}
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="wa-body">Pesan</Label>
      <Textarea id="wa-body" ref={ref} rows={10} maxLength={WHATSAPP_LIMITS.body} value={body} aria-invalid={!!errors.body} onChange={(e) => setBody(e.target.value)} />
      {errors.body && <p className="text-xs text-destructive">{errors.body}</p>}
    </div>
    <div className="space-y-1.5">
      <p className="text-sm font-medium">Variabel</p>
      <div className="flex flex-wrap gap-1.5">{orderVariableNames(getPublicSettings()['shopkit.reviews'] === true).map((v) => <button key={v} type="button" onClick={() => insert(v)}
        className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs hover:border-primary">{v}</button>)}</div>
    </div>
  </FormSheet>
}
