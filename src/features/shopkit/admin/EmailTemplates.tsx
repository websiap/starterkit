/** @jsxImportSource react */
// Pengaturan > Template Email (`/admin/store/email`): Berdu's email list by group; each has a subject and a plain-text
// body with `{{ variables }}`, an on/off switch, Kembalikan ke bawaan, and Kirim test email.
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { AdminLink } from './RequireAccess'
import { AlertTriangle, Loader2, Mail, RotateCcw, Send } from 'lucide-react'
import { toast } from 'sonner'
import { BALANCE_VARIABLES, CART_VARIABLES, CUSTOMER_VARIABLES, EMAIL_LIMITS, orderVariableNames, PO_VARIABLES, POINTS_VARIABLES, type EmailGroup, type EmailTemplateView } from '@/features/shopkit/email-templates'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { getPublicSettings } from '@/ui/site'
import { request, RequestError } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { SectionNav, SETTINGS_LINKS } from './SectionNav'

const API = '/api/admin/shopkit/email-templates'
type List = { templates: EmailTemplateView[]; mailEnabled: boolean; staffEmails: string[] }
const GROUPS: EmailGroup[] = ['Pelanggan', 'Order', 'PO List', 'Poin', 'Saldo', 'Staf']

export default function EmailTemplates() {
  const { data } = useQuery<List>({ queryKey: [API] })
  const [params, setParams] = useSearchParams()
  const current = data ? (data.templates.find((t) => t.key === params.get('t')) ?? data.templates[0]!) : null
  return <div className="space-y-6">
    <PageHeader title="Template Email" description="Email yang dikirim toko ke pembeli dan staf. Tulis teks biasa; {{ variabel }} diisi otomatis." />
    <SectionNav links={SETTINGS_LINKS} label="Pengaturan" />
    {!data || !current ? <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div> : <>
    {!data.mailEnabled && <Alert><AlertTriangle /><AlertDescription>
      <p>Email belum aktif, jadi belum ada yang dikirim. Atur SMTP di <AdminLink className="font-medium underline" to="/admin/settings">Integrasi &amp; Sistem</AdminLink>.</p></AlertDescription></Alert>}
    <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
      <nav aria-label="Daftar template" className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        {GROUPS.filter((group) => data.templates.some((t) => t.group === group)).map((group) => <div key={group}>
          <p className="mb-1 px-2 text-xs font-medium uppercase text-muted-foreground">{group}</p>
          <ul>{data.templates.filter((t) => t.group === group).map((t) => <li key={t.key}>
            <button type="button" aria-current={t.key === current.key ? 'page' : undefined} onClick={() => setParams({ t: t.key })}
              className={cn('flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted', t.key === current.key && 'bg-muted font-medium')}>
              <span className="truncate">{t.label}</span>
              {!t.enabled ? <Badge variant="outline">Mati</Badge> : t.custom && <Badge variant="secondary">Diubah</Badge>}
            </button>
          </li>)}</ul>
        </div>)}
      </nav>
      <Editor key={`${current.key}:${current.custom}:${current.subject}`} template={current} staffEmails={data.staffEmails} mailEnabled={data.mailEnabled} />
    </div>
    </>}
  </div>
}

function Editor({ template, staffEmails, mailEnabled }: { template: EmailTemplateView; staffEmails: string[]; mailEnabled: boolean }) {
  const [subject, setSubject] = useState(template.subject)
  const [body, setBody] = useState(template.body)
  const [enabled, setEnabled] = useState(template.enabled)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [to, setTo] = useState(staffEmails[0] ?? '')
  const [testing, setTesting] = useState(false)
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const lastField = useRef<'subject' | 'body'>('body')
  const subjectRef = useRef<HTMLInputElement>(null)
  const dirty = subject !== template.subject || body !== template.body || enabled !== template.enabled
  useEffect(() => { setTo((t) => t || staffEmails[0] || '') }, [staffEmails])

  /** Puts `{{ name }}` at the cursor of the field last used. */
  function insert(name: string) {
    const token = `{{ ${name} }}`
    const field = lastField.current === 'subject' ? subjectRef.current : bodyRef.current
    const value = lastField.current === 'subject' ? subject : body
    const start = field?.selectionStart ?? value.length, end = field?.selectionEnd ?? value.length
    const next = value.slice(0, start) + token + value.slice(end)
    if (lastField.current === 'subject') setSubject(next); else setBody(next)
    requestAnimationFrame(() => { field?.focus(); field?.setSelectionRange(start + token.length, start + token.length) })
  }

  async function save() {
    setBusy(true); setErrors({})
    try {
      await request(`${API}/${template.key}`, 'PUT', { subject, body, enabled })
      toast.success('Template disimpan.')
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) setErrors(fields)
      toast.error(fields ? 'Periksa isian yang ditandai.' : failure instanceof Error ? failure.message : 'Gagal menyimpan template.')
    } finally { setBusy(false) }
  }

  async function test() {
    setTesting(true); setErrors(({ to: _, ...rest }) => rest)
    try {
      if (dirty) await request(`${API}/${template.key}`, 'PUT', { subject, body, enabled })
      await request(`${API}/${template.key}/test`, 'POST', { to })
      toast.success(`Email tes dikirim ke ${to}.`)
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) setErrors(fields)
      toast.error(fields?.to ?? (failure instanceof Error ? failure.message : 'Gagal mengirim email tes.'))
    } finally { setTesting(false) }
  }

  const variables = template.vars === 'order' ? orderVariableNames(getPublicSettings()['shopkit.reviews'] === true) : template.vars === 'cart' ? CART_VARIABLES : template.vars === 'po' ? PO_VARIABLES : template.vars === 'points' ? POINTS_VARIABLES : template.vars === 'balance' ? BALANCE_VARIABLES : CUSTOMER_VARIABLES
  return <section aria-labelledby="template-title" className="space-y-5 rounded-xl border bg-card p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="template-title" className="font-semibold">{template.label}</h2>
        <p className="text-sm text-muted-foreground">{template.description} Dikirim ke {template.to === 'staff' ? (staffEmails.length ? staffEmails.join(', ') : 'email profil staf (belum ada yang diisi)') : 'pembeli'}.</p>
      </div>
      {template.required ? <Badge variant="secondary">Selalu dikirim</Badge>
        : <label className="flex items-center gap-2 text-sm"><Switch checked={enabled} onCheckedChange={setEnabled} />{enabled ? 'Aktif' : 'Mati'}</label>}
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="subject">Subjek</Label>
      <Input id="subject" ref={subjectRef} maxLength={EMAIL_LIMITS.subject} value={subject} aria-invalid={!!errors.subject}
        onFocus={() => { lastField.current = 'subject' }} onChange={(e) => setSubject(e.target.value)} />
      {errors.subject && <p className="text-xs text-destructive">{errors.subject}</p>}
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="body">Isi email</Label>
      <Textarea id="body" ref={bodyRef} rows={14} maxLength={EMAIL_LIMITS.body} className="font-mono text-sm" value={body} aria-invalid={!!errors.body}
        onFocus={() => { lastField.current = 'body' }} onChange={(e) => setBody(e.target.value)} />
      {errors.body && <p className="text-xs text-destructive">{errors.body}</p>}
    </div>
    <div className="space-y-1.5">
      <p className="text-sm font-medium">Variabel</p>
      <p className="text-xs text-muted-foreground">Klik untuk menyisipkan di posisi kursor. Nama yang tidak dikenal dibiarkan apa adanya.</p>
      <div className="flex flex-wrap gap-1.5">{variables.map((v) => <button key={v} type="button" onClick={() => insert(v)}
        className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs hover:border-primary">{v}</button>)}</div>
    </div>
    <div className="flex flex-wrap items-center gap-2 border-t pt-4">
      <Button disabled={busy || !dirty} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}Simpan</Button>
      {template.custom && <Button variant="ghost" onClick={() => setRestoring(true)}><RotateCcw />Kembalikan ke bawaan</Button>}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Mail className="size-4 text-muted-foreground" />
        <Input aria-label="Kirim email tes ke" type="email" placeholder="email@toko.id" className="h-9 w-56" value={to} aria-invalid={!!errors.to} onChange={(e) => setTo(e.target.value)} />
        <Button variant="outline" disabled={testing || !to.trim() || !mailEnabled} title={mailEnabled ? undefined : 'Email belum aktif'} onClick={() => void test()}>
          {testing ? <Loader2 className="animate-spin" /> : <Send />}Kirim test email</Button>
      </div>
    </div>
    <ConfirmDialog open={restoring} onOpenChange={setRestoring} confirmLabel="Kembalikan" title="Kembalikan template ke bawaan?"
      description="Subjek dan isi yang kamu ubah diganti teks bawaan."
      onConfirm={async () => { await request(`${API}/${template.key}`, 'DELETE'); toast.success('Template dikembalikan ke bawaan.') }} />
  </section>
}
