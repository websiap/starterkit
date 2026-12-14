/** @jsxImportSource react */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { RotateCcw, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request, useUnsaved } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { ORDER_MAIL_LABELS, type OrderMailKind } from '../contract'
import { MAIL_LIMITS, MAIL_VARIABLES, MAIL_WHEN, variablesOf, type MailTemplate, type MailTemplateList, type MailTemplateSource } from '../mail-templates'
import { Panel } from './DesignPage'
import { attempt } from './EventWorkspace'

const SOURCE_LABELS: Record<MailTemplateSource, string> = { default: 'Bawaan', global: 'Semua acara', event: 'Khusus acara ini' }
const same = (a: MailTemplate, b: MailTemplate) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The email template editor (SPEC: "Template email"), for all events or, with `eventId`, for one: an event shows the
 * template it follows until it saves its own.
 */
export function MailTemplates({ eventId }: { eventId?: number }) {
  const base = eventId === undefined ? '/api/admin/email' : `/api/admin/acara/${eventId}/email`
  const own: MailTemplateSource = eventId === undefined ? 'global' : 'event'
  const { data, error } = useQuery<MailTemplateList>({ queryKey: [base] })
  const [kind, setKind] = useState<OrderMailKind>('completed')
  /** Unsaved edits, kept per email while looking at another one. */
  const [drafts, setDrafts] = useState<Partial<Record<OrderMailKind, MailTemplate>>>({})
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<'reset' | 'test' | null>(null)
  const body = useRef<HTMLTextAreaElement>(null)
  const edited = (data?.templates ?? []).filter((t) => drafts[t.kind] && !same(drafts[t.kind]!, t.template)).map((t) => t.kind)
  useUnsaved(edited.length > 0, busy)

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <Skeleton className="h-96 w-full rounded-xl" />
  const current = data.templates.find((t) => t.kind === kind)!
  const draft = drafts[kind] ?? current.template
  const dirty = edited.includes(kind)
  const custom = current.source === own
  const set = (patch: Partial<MailTemplate>) => setDrafts((all) => ({ ...all, [kind]: { ...draft, ...patch } }))
  const discard = () => setDrafts(({ [kind]: _dropped, ...rest }) => rest)

  async function save() {
    setBusy(true)
    if (await attempt(() => request(`${base}/${kind}`, 'PUT', draft), 'Template disimpan.')) discard()
    setBusy(false)
  }
  /** Puts a variable where the cursor is in the body. */
  function insert(name: string) {
    const field = body.current
    const [from, to] = field ? [field.selectionStart, field.selectionEnd] : [draft.body.length, draft.body.length]
    const text = `{{${name}}}`
    set({ body: draft.body.slice(0, from) + text + draft.body.slice(to) })
    requestAnimationFrame(() => { field?.focus(); field?.setSelectionRange(from + text.length, from + text.length) })
  }

  return <div className="space-y-6">
    {!data.mail_ready && <Alert><AlertDescription><p>Email belum aktif, jadi belum ada yang dikirim ke pembeli. Template tetap bisa disiapkan. <Link to="/admin/settings" className="underline underline-offset-4">Atur SMTP di Pengaturan</Link></p></AlertDescription></Alert>}

    <div role="radiogroup" aria-label="Jenis email" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{data.templates.map((t) =>
      <button key={t.kind} type="button" role="radio" aria-checked={t.kind === kind} onClick={() => setKind(t.kind)}
        className={cn('flex items-start justify-between gap-2 rounded-lg border p-3 text-left', t.kind === kind ? 'border-primary bg-primary/5' : 'hover:bg-accent')}>
        <span className="min-w-0"><span className="block text-sm font-medium">{ORDER_MAIL_LABELS[t.kind]}</span>
          <span className="block text-xs text-muted-foreground">{!t.template.enabled && 'Nonaktif · '}{edited.includes(t.kind) ? <span className="text-warning">Belum disimpan</span> : SOURCE_LABELS[t.source]}</span></span>
        {t.source === own && <Badge variant="secondary">Diubah</Badge>}
      </button>)}</div>

    <div className="grid gap-6 2xl:grid-cols-2">
      <div className="min-w-0 space-y-6">
        <Panel title={ORDER_MAIL_LABELS[kind]} hint={`Dikirim saat: ${MAIL_WHEN[kind]}`}>
          {eventId !== undefined && !custom && <p className="rounded-lg bg-muted px-3 py-2 text-sm">Acara ini mengikuti template {current.source === 'global' ? 'semua acara' : 'bawaan'}. Simpan perubahan di sini untuk membuat versi khusus acara ini.</p>}
          <div className="flex items-center justify-between gap-3"><Label htmlFor="mail-enabled">Kirim email ini</Label><Switch id="mail-enabled" checked={draft.enabled} onCheckedChange={(enabled) => set({ enabled })} /></div>
          {([['subject', 'Subjek'], ['heading', 'Judul di dalam email']] as const).map(([key, label]) => <div key={key} className="space-y-2">
            <Label htmlFor={`mail-${key}`}>{label}</Label><Input id={`mail-${key}`} maxLength={MAIL_LIMITS[key]} value={draft[key]} onChange={(e) => set({ [key]: e.target.value })} /></div>)}
          <div className="space-y-2"><Label htmlFor="mail-body">Isi</Label>
            <Textarea ref={body} id="mail-body" rows={14} maxLength={MAIL_LIMITS.body} value={draft.body} onChange={(e) => set({ body: e.target.value })} />
            <p className="text-xs text-muted-foreground">Pisahkan paragraf dengan baris kosong. Paragraf yang variabelnya kosong tidak ikut dikirim, mis. jumlah dibayar pada pesanan gratis.</p></div>
          <div className="space-y-2"><p className="text-sm font-medium">Sisipkan variabel ke isi</p>
            <div className="flex flex-wrap gap-1.5">{variablesOf(kind).map((name) => <button key={name} type="button" title={MAIL_VARIABLES[name]} onClick={() => insert(name)}
              className="rounded-md border px-2 py-1 text-xs hover:bg-accent">{MAIL_VARIABLES[name].split(/[;,]/)[0]}</button>)}</div></div>
          <div className="space-y-2"><Label htmlFor="mail-button">Label tombol</Label><Input id="mail-button" maxLength={MAIL_LIMITS.button} value={draft.button} onChange={(e) => set({ button: e.target.value })} /></div>
        </Panel>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {custom && <Button variant="ghost" className="mr-auto" disabled={busy} onClick={() => setDialog('reset')}><RotateCcw />{eventId === undefined ? 'Kembalikan ke bawaan' : 'Ikuti template semua acara'}</Button>}
          {data.mail_ready && <Button variant="outline" onClick={() => setDialog('test')}><Send />Kirim tes</Button>}
          {dirty && <Button variant="outline" disabled={busy} onClick={discard}>Batalkan</Button>}
          <Button disabled={!dirty || busy} onClick={() => void save()}>{eventId !== undefined && !custom ? 'Simpan untuk acara ini' : 'Simpan'}</Button>
        </div>
      </div>
      <MailPreview path={`${base}/${kind}/pratinjau`} template={draft} />
    </div>

    <ConfirmDialog open={dialog === 'reset'} onOpenChange={(o) => setDialog(o ? 'reset' : null)} destructive confirmLabel="Hapus versi ini"
      title={eventId === undefined ? 'Kembalikan ke bawaan?' : 'Ikuti template semua acara?'}
      description={`Teks “${ORDER_MAIL_LABELS[kind]}” yang Anda simpan ${eventId === undefined ? 'untuk semua acara' : 'untuk acara ini'} akan dihapus.`}
      onConfirm={async () => { await request(`${base}/${kind}`, 'DELETE'); discard(); toast.success('Template dikembalikan.') }} />
    {dialog === 'test' && <TestDialog path={`${base}/${kind}/tes`} template={draft} onClose={() => setDialog(null)} />}
  </div>
}

/** The email as the buyer gets it, from a made-up order. Follows the edits, saved or not. */
function MailPreview({ path, template }: { path: string; template: MailTemplate }) {
  const [mail, setMail] = useState<{ subject: string; html: string } | null>(null)
  const [problem, setProblem] = useState('')
  const draft = JSON.stringify(template)
  useEffect(() => {
    const abort = new AbortController()
    // Plain fetch: `request` would refetch every query after a POST.
    const timer = setTimeout(() => {
      fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: draft, signal: abort.signal })
        .then(async (response) => {
          const data = await response.json() as { subject: string; html: string; error?: string }
          if (response.ok) { setMail(data); setProblem('') } else setProblem(data.error ?? 'Pratinjau gagal dimuat.')
        })
        .catch(() => { if (!abort.signal.aborted) setProblem('Pratinjau gagal dimuat.') })
    }, 400)
    return () => { clearTimeout(timer); abort.abort() }
  }, [path, draft])
  return <section className="min-w-0 space-y-3 2xl:sticky 2xl:top-6 2xl:self-start" aria-label="Pratinjau">
    <h3 className="font-semibold">Pratinjau</h3>
    {problem && <Alert variant="destructive" role="status"><AlertDescription>{problem}</AlertDescription></Alert>}
    {mail && <div className="overflow-hidden rounded-xl border">
      <p className="border-b bg-card px-4 py-2 text-sm wrap-anywhere"><span className="text-muted-foreground">Subjek: </span>{mail.subject}</p>
      <iframe title="Pratinjau email" sandbox="" srcDoc={mail.html} className="h-[640px] w-full bg-white" />
    </div>}
  </section>
}

function TestDialog({ path, template, onClose }: { path: string; template: MailTemplate; onClose: () => void }) {
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    if (await attempt(() => request(path, 'POST', { ...template, to: to.trim() }), `Email tes untuk ${to.trim()} masuk antrean.`)) onClose()
    setBusy(false)
  }
  return <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
    <DialogContent><form onSubmit={submit} className="space-y-4">
      <DialogHeader><DialogTitle>Kirim tes</DialogTitle><DialogDescription>Isi yang sedang Anda edit dikirim dengan data contoh. Tautannya tidak membuka pesanan sungguhan.</DialogDescription></DialogHeader>
      <div className="space-y-2"><Label htmlFor="mail-test">Kirim ke</Label><Input id="mail-test" type="email" required autoFocus maxLength={254} value={to} onChange={(e) => setTo(e.target.value)} /></div>
      <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={busy}>Kirim</Button></DialogFooter>
    </form></DialogContent>
  </Dialog>
}
