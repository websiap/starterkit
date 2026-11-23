/** @jsxImportSource react */
// The CS task list (the "Tindak lanjut" prototype screen): messages CS sends from their own WhatsApp. Opening
// the wa.me link records nothing — the explicit "Tandai terkirim" (or "Lewati") does, and the server rechecks
// eligibility at both moments, dropping a task whose donation was paid meanwhile or whose recipient opted out.
// Links in a message are stored relative; this page makes them absolute with `location.origin` when it builds
// the wa.me link and shows the text.
import { useState, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, CheckCheck, CircleCheck, CircleX, ListOrdered, MessageCircle, X } from 'lucide-react'
import { toast } from 'sonner'
import type { FollowupStageView, TaskDetail, TaskKind, TaskView } from '@/features/donations/contract'
import { displayAmount } from '@/features/donations/money'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Textarea } from '@/ui/components/textarea'
import { request, type Workspace } from '@/ui/shared'
import { useOutletContext } from 'react-router-dom'

const when = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const rp = (value: string, currency: 'IDR' | 'MYR') => displayAmount(BigInt(value), currency)
const KEY = ['/api/operasional/tugas']

const KINDS: Record<TaskKind, { label: string; badge: 'default' | 'secondary' | 'outline' | 'success' | 'warning' }> = {
  new_donation: { label: 'Donasi baru', badge: 'warning' },
  proof: { label: 'Bukti masuk', badge: 'warning' },
  success: { label: 'Terima kasih', badge: 'success' },
  receipt_link: { label: 'Tautan invoice', badge: 'secondary' },
  followup: { label: 'Pengingat', badge: 'default' },
  broadcast: { label: 'Kabar', badge: 'outline' },
}
const KIND_FILTERS: (TaskKind | 'all')[] = ['all', 'new_donation', 'proof', 'success', 'receipt_link', 'followup', 'broadcast']
const TABS = [
  { key: 'open', label: 'Perlu dikirim' },
  { key: 'later', label: 'Terjadwal' },
  { key: 'done', label: 'Selesai' },
] as const
const SKIP_REASONS = ['Nomor tidak aktif / salah', 'Donatur minta tidak dihubungi (opt-out)', 'Sudah dihubungi lewat kanal lain', 'Lainnya']

/** Relative links become absolute: the wa.me text needs a full URL, and only the browser knows the origin. */
const absolutize = (message: string) =>
  message.replace(/(^|\s)\/(invoice|kuitansi)\//g, `$1${location.origin}/$2/`)

const waLink = (whatsapp: string, message: string) =>
  `https://wa.me/${whatsapp}?text=${encodeURIComponent(message)}`

function ComposeDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const client = useQueryClient()
  const [step, setStep] = useState<'compose' | 'confirm' | 'skip'>('compose')
  const [reason, setReason] = useState(SKIP_REASONS[0]!)
  const [edited, setEdited] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const { data, error, isLoading } = useQuery<TaskDetail>({
    queryKey: [...KEY, id],
    queryFn: () => request<TaskDetail>(`/api/operasional/tugas/${id}`, 'GET'),
  })
  const mark = async (result: 'sent' | 'skipped') => {
    if (!data) return
    setBusy(true)
    try {
      await request(`/api/operasional/tugas/${id}`, 'POST', {
        result,
        ...(result === 'sent' && edited !== null ? { message: edited } : {}),
        ...(result === 'skipped' ? { reason } : {}),
      })
      toast.success(result === 'sent' ? 'Ditandai terkirim.' : 'Tugas dilewati.')
      void client.invalidateQueries({ queryKey: KEY })
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal.')
      void client.invalidateQueries({ queryKey: KEY })
      onClose()
    } finally { setBusy(false) }
  }
  const task = data?.task
  const message = edited ?? (data ? absolutize(data.message) : '')
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true">
    <div className="grid max-h-[calc(100svh-2rem)] w-full max-w-lg gap-4 overflow-y-auto rounded-lg border bg-background p-6 shadow-lg">
      <div className="space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-lg font-semibold">{task ? (task.stage ? `Tahap ${task.stage} · ${task.templateName}` : task.templateName) : 'Tugas'}</h2>
          <Button type="button" variant="ghost" size="icon" aria-label="Tutup" onClick={onClose}><X /></Button>
        </div>
        {task && <p className="text-sm text-muted-foreground">{task.contactName} · +{task.whatsapp.replace(/^(\d{2})(\d{3})(\d{4})(\d*)$/, '$1 $2-$3-$4')}</p>}
      </div>
      {error && <p className="text-sm text-destructive">{error instanceof Error ? error.message : 'Gagal memuat.'}</p>}
      {isLoading && !error && <Skeleton className="h-40 w-full" />}
      {data && <div className="space-y-2 rounded-lg border p-3 text-sm">
        {data.checks.map(check => <p key={check.label} className="flex items-center gap-2">
          {check.ok ? <CircleCheck className="size-4 text-success" /> : <CircleX className="size-4 text-destructive" />}{check.label}
        </p>)}
      </div>}
      {data && <>
        <div className="space-y-2">
          <Label htmlFor="d-msg">Pesan</Label>
          <Textarea id="d-msg" className="min-h-48" value={message} onChange={e => setEdited(e.target.value)} />
          <p className="text-xs text-muted-foreground">Dari template “{task?.templateName}”. Perubahan di sini hanya untuk pesan ini.</p>
        </div>
        {step === 'compose' && <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="ghost" onClick={() => setStep('skip')}>Lewati…</Button>
          <Button type="button" onClick={() => { window.open(waLink(task!.whatsapp, message), '_blank', 'noreferrer'); setStep('confirm') }}>
            <MessageCircle />Buka WhatsApp
          </Button>
        </div>}
        {step === 'confirm' && <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3">
          <p className="text-sm font-medium">Sudah terkirim di WhatsApp?</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => setStep('compose')}>Belum, nanti</Button>
            <Button type="button" disabled={busy} onClick={() => void mark('sent')}><Check />Tandai terkirim</Button>
          </div>
        </div>}
        {step === 'skip' && <div className="space-y-2">
          <Label htmlFor="d-reason">Alasan dilewati</Label>
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger id="d-reason"><SelectValue /></SelectTrigger>
            <SelectContent>{SKIP_REASONS.map(option => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent>
          </Select>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => setStep('compose')}>Batal</Button>
            <Button type="button" disabled={busy} onClick={() => void mark('skipped')}>Lewati tugas</Button>
          </div>
        </div>}
      </>}
    </div>
  </div>
}

function OpenCard({ task, onCompose }: { task: TaskView; onCompose: () => void }) {
  const batch = task.occurrenceId !== null
  return <Card className="gap-0 py-0">
    <CardContent className="flex flex-wrap items-center gap-4 py-4">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={KINDS[task.kind].badge}>{KINDS[task.kind].label}</Badge>
          <span className="text-sm font-medium">{task.stage ? `Tahap ${task.stage} · ${task.templateName}` : task.templateName}</span>
        </div>
        <p className="text-sm"><span className="font-medium">{task.contactName}</span> <span className="text-muted-foreground">· +{task.whatsapp}</span></p>
        <p className="text-xs text-muted-foreground">
          {task.campaignTitle}{task.invoice ? ` · ${task.invoice}` : ''}{task.amount && task.currency ? ` · ${rp(task.amount, task.currency)}` : ''}
          {batch ? ' · pesan grup' : ''}
        </p>
      </div>
      <Button type="button" onClick={onCompose}>{batch ? <ListOrdered /> : <MessageCircle />}{batch ? 'Mulai kirim' : 'Kirim'}</Button>
    </CardContent>
  </Card>
}

const STATE_BADGE = { sent: { label: 'Terkirim', variant: 'success' as const }, skipped: { label: 'Dilewati', variant: 'secondary' as const }, dropped: { label: 'Gugur', variant: 'outline' as const }, cancelled: { label: 'Dibatalkan', variant: 'outline' as const } }

/** The five follow-up stages (administrator only): how long after checkout each reminder waits, which template
 *  it renders, and whether it is on. A stage's already-created tasks stay as they are when this changes. */
function StagesCard() {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const stages = useQuery({ queryKey: ['/api/operasional/tahap'], queryFn: () => request<{ stages: FollowupStageView[] }>('/api/operasional/tahap', 'GET') })
  const templates = useQuery({ queryKey: ['/api/admin/pesan'], queryFn: () => request<{ templates: { id: number; kind: string; name: string }[] }>('/api/admin/pesan', 'GET'), retry: false })
  const followups = (templates.data?.templates ?? []).filter(t => t.kind === 'followup')
  const [draft, setDraft] = useState<Record<number, { delayHours: number; templateId: number; enabled: boolean }>>({})
  const row = (stage: FollowupStageView) => draft[stage.stage] ?? { delayHours: stage.delayHours, templateId: stage.templateId, enabled: stage.enabled }
  const save = async (stage: FollowupStageView) => {
    setBusy(true)
    try {
      await request(`/api/operasional/tahap/${stage.stage}`, 'PUT', row(stage))
      toast.success(`Tahap ${stage.stage} disimpan.`)
      void client.invalidateQueries({ queryKey: ['/api/operasional/tahap'] })
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Gagal menyimpan.') } finally { setBusy(false) }
  }
  return <Card className="gap-0 py-0">
    <CardContent className="space-y-3 py-5">
      <div>
        <h3 className="font-semibold">Tahap pengingat</h3>
        <p className="text-sm text-muted-foreground">Lima tahap tindak lanjut donasi yang menunggu. Setiap tahap membuat satu tugas per donasi — pengirimannya tetap lewat CS.</p>
      </div>
      {stages.isLoading && <Skeleton className="h-24 w-full" />}
      <div className="space-y-2">
        {(stages.data?.stages ?? []).map(stage => {
          const value = row(stage)
          const dirty = value.delayHours !== stage.delayHours || value.templateId !== stage.templateId || value.enabled !== stage.enabled
          return <div key={stage.stage} className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
            <div className="w-20 space-y-1">
              <Label htmlFor={`stage-${stage.stage}`}>Tahap</Label>
              <div id={`stage-${stage.stage}`} className="py-2 text-sm font-medium">{stage.stage}</div>
            </div>
            <div className="w-28 space-y-1">
              <Label htmlFor={`delay-${stage.stage}`}>Jeda (jam)</Label>
              <Input id={`delay-${stage.stage}`} type="number" min={1} max={8760} value={value.delayHours}
                onChange={e => setDraft({ ...draft, [stage.stage]: { ...value, delayHours: Math.max(1, Math.min(8760, Number(e.target.value) || 1)) } })} />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <Label>Template</Label>
              <Select value={String(value.templateId)} onValueChange={v => setDraft({ ...draft, [stage.stage]: { ...value, templateId: Number(v) } })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{followups.map(t => <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm">
              <Checkbox checked={value.enabled} onCheckedChange={checked => setDraft({ ...draft, [stage.stage]: { ...value, enabled: checked === true } })} />
              Aktif
            </label>
            <Button type="button" size="sm" variant={dirty ? 'default' : 'outline'} disabled={!dirty || busy} onClick={() => void save(stage)}>Simpan</Button>
          </div>
        })}
      </div>
    </CardContent>
  </Card>
}

export default function Tugas() {
  const { user } = useOutletContext<Workspace>()
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('open')
  const [kind, setKind] = useState<TaskKind | 'all'>('all')
  const [composeId, setComposeId] = useState<number | null>(null)
  const query = useMemo(() => `tab=${tab}&kind=${kind}`, [tab, kind])
  const { data, error, isLoading } = useQuery<{ tasks: TaskView[] }>({
    queryKey: [...KEY, query],
    queryFn: () => request<{ tasks: TaskView[] }>(`/api/operasional/tugas?${query}`, 'GET'),
  })
  const tasks = data?.tasks ?? []
  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Tindak lanjut</h1>
      <p className="text-sm text-muted-foreground">Pesan yang perlu Anda kirim sendiri lewat WhatsApp. Membuka WhatsApp belum dihitung terkirim: tandai setelah pesan benar-benar terkirim.</p>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Status tugas">
        {TABS.map(entry => <Button key={entry.key} type="button" role="tab" aria-selected={tab === entry.key}
          variant={tab === entry.key ? 'default' : 'outline'} size="sm" onClick={() => setTab(entry.key)}>{entry.label}</Button>)}
      </div>
      <div className="flex flex-wrap gap-2">
        {KIND_FILTERS.map(entry => <Button key={entry} type="button" variant="outline" size="sm"
          className={kind === entry ? 'border-primary bg-primary/5 font-medium text-primary' : 'border-dashed'}
          onClick={() => setKind(entry)}>{entry === 'all' ? 'Semua' : KINDS[entry].label}</Button>)}
      </div>
    </div>
    {error && <p className="text-sm text-destructive">{error instanceof Error ? error.message : 'Gagal memuat.'}</p>}
    {isLoading && <Skeleton className="h-24 w-full" />}
    {!isLoading && !error && tab === 'open' && (tasks.length
      ? <div className="space-y-3">{tasks.map(task => <OpenCard key={task.id} task={task} onCompose={() => setComposeId(task.id)} />)}</div>
      : <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-6 py-12 text-center">
        <div className="flex size-11 items-center justify-center rounded-full bg-muted"><CheckCheck className="size-5 text-muted-foreground" /></div>
        <div className="max-w-sm space-y-1">
          <p className="font-medium">Tidak ada tugas</p>
          <p className="text-sm text-muted-foreground">Semua pesan untuk saat ini sudah ditangani.</p>
        </div>
      </div>)}
    {!isLoading && !error && tab === 'later' && <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader><TableRow><TableHead className="pl-3">Tugas</TableHead><TableHead>Penerima</TableHead><TableHead>Muncul</TableHead></TableRow></TableHeader>
        <TableBody>
          {tasks.map(task => <TableRow key={task.id}>
            <TableCell className="pl-3">{task.stage ? `Tahap ${task.stage} · ${task.templateName}` : task.templateName}</TableCell>
            <TableCell>{task.contactName}</TableCell>
            <TableCell className="text-muted-foreground">{when.format(task.appearAt)}</TableCell>
          </TableRow>)}
          {!tasks.length && <TableRow><TableCell colSpan={3} className="py-10 text-center text-muted-foreground">Tidak ada tugas terjadwal.</TableCell></TableRow>}
        </TableBody>
      </Table>
    </div>}
    {!isLoading && !error && tab === 'done' && <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader><TableRow><TableHead className="pl-3">Tugas</TableHead><TableHead>Penerima</TableHead><TableHead>Hasil</TableHead><TableHead>Oleh</TableHead></TableRow></TableHeader>
        <TableBody>
          {tasks.map(task => <TableRow key={task.id}>
            <TableCell className="pl-3">{task.stage ? `Tahap ${task.stage} · ${task.templateName}` : task.templateName}</TableCell>
            <TableCell>{task.contactName}</TableCell>
            <TableCell>{task.state === 'sent'
              ? <Badge variant="success">Terkirim</Badge>
              : <Badge variant="secondary">{task.state === 'skipped' ? 'Dilewati' : 'Gugur'}{task.resultNote ? `: ${task.resultNote}` : ''}</Badge>}</TableCell>
            <TableCell className="text-muted-foreground">{task.actorName ?? 'Sistem'}{task.actedAt ? ` · ${when.format(task.actedAt)}` : ''}</TableCell>
          </TableRow>)}
          {!tasks.length && <TableRow><TableCell colSpan={4} className="py-10 text-center text-muted-foreground">Belum ada tugas selesai.</TableCell></TableRow>}
        </TableBody>
      </Table>
    </div>}
    {composeId !== null && <ComposeDialog id={composeId} onClose={() => setComposeId(null)} />}
    {user.role === 'admin' && <StagesCard />}
  </div>
}
