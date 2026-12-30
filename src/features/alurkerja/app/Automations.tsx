/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, ClipboardList, Pencil, Plus, Trash2, Webhook } from 'lucide-react'
import { toast } from 'sonner'
import type { LibraryPayload, WorkflowSummary } from '@/features/alurkerja/contract'
import { describeRule, type NewLink, type Schedule, type ShareLink } from '@/features/alurkerja/contract-automation'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { CopyOnce } from './CopyOnce'
import { linkState } from './links'
import { ScheduleSheet, SELECT_CLASS } from './ScheduleSheet'
import { formatMoment } from './time'

const SCHEDULES = '/api/alurkerja/schedules'
const LINKS = '/api/alurkerja/links'

type SharedKind = 'form' | 'hook'
const KIND_TEXT: Record<SharedKind, { add: string; title: string; description: string; empty: string; ready: string; revoke: string }> = {
  form: {
    add: 'Buat formulir publik',
    title: 'Formulir publik baru',
    description: 'Siapa pun yang memegang tautan bisa memulai eksekusi dengan mengisi tugas pertama, tanpa akun.',
    empty: 'Bagikan tautan formulir, misalnya untuk permintaan layanan. Setiap kiriman memulai satu eksekusi.',
    ready: 'Formulir publik siap',
    revoke: 'Formulir di tautan ini langsung berhenti menerima kiriman. Eksekusi yang sudah ada tidak berubah.',
  },
  hook: {
    add: 'Buat pemicu',
    title: 'Pemicu masuk baru',
    description: 'Sistem lain, misalnya toko daring, memulai eksekusi dengan mengirim data ke alamat rahasia.',
    empty: 'Hubungkan sistem lain, misalnya toko daring: setiap data yang dikirim ke alamat pemicu memulai satu eksekusi.',
    ready: 'Pemicu masuk siap',
    revoke: 'Sistem yang memakai alamat ini tidak bisa lagi memulai eksekusi.',
  },
}

export default function Automations() {
  const { data: library } = useQuery<LibraryPayload>({ queryKey: ['/api/alurkerja/library'] })
  const workflows = (library?.workflows ?? []).filter((w) => w.publishedVersionId !== null && w.status === 'active')
  return (
    <div className="space-y-6">
      <PageHeader title="Otomasi" description="Mulai eksekusi tanpa menekan tombol: menurut jadwal, dari formulir publik, atau dari sistem lain." />
      <Tabs defaultValue="schedules" className="space-y-4">
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="schedules">Jadwal</TabsTrigger>
          <TabsTrigger value="form">Formulir publik</TabsTrigger>
          <TabsTrigger value="hook">Pemicu masuk</TabsTrigger>
        </TabsList>
        <TabsContent value="schedules"><Schedules workflows={workflows} /></TabsContent>
        <TabsContent value="form"><SharedLinks kind="form" workflows={workflows} /></TabsContent>
        <TabsContent value="hook"><SharedLinks kind="hook" workflows={workflows} /></TabsContent>
      </Tabs>
    </div>
  )
}

const Failure = ({ error }: { error: Error }) => (
  <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
)

function Schedules({ workflows }: { workflows: WorkflowSummary[] }) {
  const qc = useQueryClient()
  const { data, error } = useQuery<Schedule[]>({ queryKey: [SCHEDULES] })
  const [editing, setEditing] = useState<Schedule | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Schedule | null>(null)
  const reload = () => qc.invalidateQueries({ queryKey: [SCHEDULES] })

  if (error) return <Failure error={error} />
  if (!data) return <Skeleton className="h-32 w-full" />
  const add = <Button size="sm" onClick={() => setEditing('new')}><Plus className="size-4" />Buat jadwal</Button>
  return (
    <div className="space-y-3">
      {data.length === 0 ? (
        <EmptyState icon={CalendarClock} title="Belum ada jadwal" description="Jalankan alur kerja berulang, misalnya tutup buku tiap akhir bulan, tanpa harus mengingatnya." action={add} />
      ) : (
        <>
          <div className="flex justify-end">{add}</div>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full min-w-[40rem] text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Alur kerja</th>
                  <th className="px-4 py-3 font-medium">Berikutnya</th>
                  <th className="px-4 py-3 font-medium">Terakhir</th>
                  <th className="px-4 py-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {data.map((s) => (
                  <tr key={s.id} className="border-b align-top last:border-0">
                    <td className="px-4 py-3">
                      <div className="font-medium">{s.workflowEmoji} {s.workflowTitle}</div>
                      <div className="text-xs text-muted-foreground">{describeRule(s.rule)} · oleh {s.ownerName}</div>
                    </td>
                    <td className="px-4 py-3">
                      {s.active && s.nextRunAt !== null ? formatMoment(s.nextRunAt) : <Badge variant="outline">Nonaktif</Badge>}
                    </td>
                    <td className="px-4 py-3">
                      {s.lastRunId !== null && s.lastRunAt !== null
                        ? <Link className="text-primary underline-offset-4 hover:underline" to={`/app/runs/${s.lastRunId}`}>{formatMoment(s.lastRunAt)}</Link>
                        : <span className="text-muted-foreground">Belum pernah</span>}
                      {s.lastError && <p className="mt-1 max-w-64 text-xs text-destructive">{s.lastError}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" aria-label={`Ubah jadwal ${s.workflowTitle}`} onClick={() => setEditing(s)}><Pencil className="size-4" /></Button>
                        <Button variant="ghost" size="icon" aria-label={`Hapus jadwal ${s.workflowTitle}`} onClick={() => setDeleting(s)}><Trash2 className="size-4 text-destructive" /></Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {editing && (
        <ScheduleSheet key={editing === 'new' ? 'new' : editing.id} schedule={editing === 'new' ? null : editing} workflows={workflows} onClose={() => setEditing(null)} onSaved={reload} />
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Hapus jadwal "${deleting?.workflowTitle ?? ''}"?`}
        description="Eksekusi yang sudah dimulai tetap berjalan."
        confirmLabel="Hapus jadwal"
        destructive
        onConfirm={async () => {
          await request(`${SCHEDULES}/${deleting!.id}`, 'DELETE')
          setDeleting(null)
          await reload()
          toast.success('Jadwal dihapus.')
        }}
      />
    </div>
  )
}

function SharedLinks({ kind, workflows }: { kind: SharedKind; workflows: WorkflowSummary[] }) {
  const text = KIND_TEXT[kind]
  const qc = useQueryClient()
  const { data, error } = useQuery<ShareLink[]>({ queryKey: [LINKS] })
  const [open, setOpen] = useState(false)
  const [workflowId, setWorkflowId] = useState('')
  const [label, setLabel] = useState('')
  const [expiresOn, setExpiresOn] = useState('')
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<ShareLink | null>(null)

  function start() {
    setWorkflowId('')
    setLabel('')
    setExpiresOn('')
    setOpen(true)
  }

  async function create() {
    setBusy(true)
    try {
      const link = await request<NewLink>(LINKS, 'POST', { kind, workflowId: Number(workflowId), label, expiresOn: expiresOn || null })
      setOpen(false)
      setMade(link.url)
      await qc.invalidateQueries({ queryKey: [LINKS] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuat tautan.')
    } finally {
      setBusy(false)
    }
  }

  if (error) return <Failure error={error} />
  if (!data) return <Skeleton className="h-32 w-full" />
  const links = data.filter((l) => l.kind === kind)
  const add = <Button size="sm" onClick={start}><Plus className="size-4" />{text.add}</Button>
  return (
    <div className="space-y-3">
      {links.length === 0 ? (
        <EmptyState icon={kind === 'form' ? ClipboardList : Webhook} title={kind === 'form' ? 'Belum ada formulir publik' : 'Belum ada pemicu masuk'} description={text.empty} action={add} />
      ) : (
        <>
          <div className="flex justify-end">{add}</div>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full min-w-[40rem] text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Nama</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Dipakai</th>
                  <th className="px-4 py-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {links.map((l) => {
                  const state = linkState(l)
                  return (
                    <tr key={l.id} className="border-b align-top last:border-0">
                      <td className="px-4 py-3">
                        <div className="font-medium">{l.label || l.workflowTitle}</div>
                        <div className="text-xs text-muted-foreground">{l.label ? `${l.workflowTitle} · ` : ''}oleh {l.createdByName}</div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={state.active ? 'default' : 'outline'}>{state.label}</Badge>
                        {state.active && l.expiresAt !== null && <p className="mt-1 text-xs text-muted-foreground">Sampai {formatMoment(l.expiresAt)}</p>}
                      </td>
                      <td className="px-4 py-3">
                        {l.useCount} kali
                        {l.lastUsedAt !== null && <p className="text-xs text-muted-foreground">Terakhir {formatMoment(l.lastUsedAt)}</p>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {state.active && <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setRevoking(l)}>Cabut</Button>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {kind === 'hook' && (
        <div className="space-y-2 rounded-xl border bg-card p-4 text-sm">
          <p className="font-medium">Untuk pembuat sistem lain itu: contoh kiriman</p>
          <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs">{'POST <alamat pemicu>\nContent-Type: application/json\n\n{ "title": "Pesanan 1042", "values": { "nama": "Budi" } }'}</pre>
          <p className="text-xs text-muted-foreground">Nama di dalam values adalah kode isian pada alur kerja. Maksimal 60 kiriman per menit untuk setiap pemicu.</p>
        </div>
      )}
      <FormSheet
        open={open}
        onOpenChange={setOpen}
        title={text.title}
        description={text.description}
        dirty={workflowId !== '' || label !== '' || expiresOn !== ''}
        busy={busy}
        submitLabel="Buat tautan"
        onSubmit={() => void create()}
      >
        <div className="space-y-2">
          <Label htmlFor="ak-shared-workflow">Alur kerja</Label>
          <select id="ak-shared-workflow" required className={SELECT_CLASS} value={workflowId} onChange={(e) => setWorkflowId(e.target.value)}>
            <option value="" disabled>Pilih alur kerja</option>
            {workflows.map((w) => <option key={w.id} value={w.id}>{w.emoji} {w.title}</option>)}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ak-shared-label">{kind === 'form' ? 'Judul formulir (opsional)' : 'Nama pemicu (opsional)'}</Label>
          <Input id="ak-shared-label" maxLength={120} value={label} placeholder={kind === 'form' ? 'Permintaan layanan IT' : 'Toko daring'} onChange={(e) => setLabel(e.target.value)} />
          {kind === 'form' && <p className="text-xs text-muted-foreground">Tampil sebagai judul halaman. Kosongkan untuk memakai judul alur kerja.</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="ak-shared-expires">Berlaku sampai (opsional)</Label>
          <Input id="ak-shared-expires" type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
        </div>
      </FormSheet>
      <CopyOnce value={made} title={text.ready} description="Salin sekarang: demi keamanan, alamat ini tidak bisa ditampilkan lagi." onClose={() => setMade(null)} />
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(next) => !next && setRevoking(null)}
        title={`Cabut "${revoking?.label || revoking?.workflowTitle || ''}"?`}
        description={text.revoke}
        confirmLabel="Cabut"
        destructive
        onConfirm={async () => {
          await request(`${LINKS}/${revoking!.id}`, 'DELETE')
          setRevoking(null)
          await qc.invalidateQueries({ queryKey: [LINKS] })
          toast.success('Tautan dicabut.')
        }}
      />
    </div>
  )
}
