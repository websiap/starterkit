/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound, Pencil, Plus, RefreshCw, Send, Trash2, Webhook as WebhookIcon } from 'lucide-react'
import { toast } from 'sonner'
import {
  WEBHOOK_EVENTS,
  WEBHOOK_EVENT_LABELS,
  type ApiKey,
  type Webhook,
  type WebhookDelivery,
  type WebhookEvent,
} from '@/features/alurkerja/contract-automation'
import { Telegram } from '@/features/alurkerja/admin/Telegram'
import { CopyOnce } from '@/features/alurkerja/app/CopyOnce'
import { formatMoment } from '@/features/alurkerja/app/time'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

const KEYS = '/api/admin/alurkerja/api-keys'
const WEBHOOKS = '/api/admin/alurkerja/webhooks'

export default function Integrations() {
  return (
    <div className="space-y-6">
      <PageHeader title="API, Webhook & Telegram" description="Hubungkan AlurKerja dengan sistem lain: kunci API untuk membaca dan mengisi data, webhook untuk memberi tahu saat pekerjaan bergerak, dan bot Telegram untuk notifikasi anggota. Kunci API dan webhook dipasang oleh pembuat sistem lain itu." />
      <Tabs defaultValue="keys" className="space-y-4">
        <TabsList>
          <TabsTrigger value="keys">Kunci API</TabsTrigger>
          <TabsTrigger value="webhooks">Webhook</TabsTrigger>
          <TabsTrigger value="telegram">Telegram</TabsTrigger>
        </TabsList>
        <TabsContent value="keys"><ApiKeys /></TabsContent>
        <TabsContent value="webhooks"><Webhooks /></TabsContent>
        <TabsContent value="telegram"><Telegram /></TabsContent>
      </Tabs>
    </div>
  )
}

const Failure = ({ error }: { error: Error }) => (
  <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
)

function ApiKeys() {
  const qc = useQueryClient()
  const { data, error } = useQuery<ApiKey[]>({ queryKey: [KEYS] })
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [write, setWrite] = useState(false)
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<ApiKey | null>(null)

  function start() {
    setName('')
    setWrite(false)
    setOpen(true)
  }

  async function create() {
    setBusy(true)
    try {
      const { token } = await request<{ key: ApiKey; token: string }>(KEYS, 'POST', { name, write })
      setOpen(false)
      setMade(token)
      await qc.invalidateQueries({ queryKey: [KEYS] })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuat kunci API.')
    } finally {
      setBusy(false)
    }
  }

  if (error) return <Failure error={error} />
  if (!data) return <Skeleton className="h-32 w-full" />
  const add = <Button size="sm" onClick={start}><Plus className="size-4" />Buat kunci API</Button>
  return (
    <div className="space-y-3">
      {data.length === 0 ? (
        <EmptyState icon={KeyRound} title="Belum ada kunci API" description="Kunci API memberi sistem lain akses ke alur kerja, eksekusi, dan data set dengan hak Anda." action={add} />
      ) : (
        <>
          <div className="flex justify-end">{add}</div>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full min-w-[40rem] text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Nama</th>
                  <th className="px-4 py-3 font-medium">Izin</th>
                  <th className="px-4 py-3 font-medium">Terakhir dipakai</th>
                  <th className="px-4 py-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {data.map((key) => (
                  <tr key={key.id} className="border-b align-top last:border-0">
                    <td className="px-4 py-3">
                      <div className="font-medium">{key.name}</div>
                      <div className="text-xs text-muted-foreground"><code>{key.prefix}…</code> · hak {key.createdByName}</div>
                    </td>
                    <td className="px-4 py-3"><Badge variant="secondary">{key.scopes.includes('write') ? 'Baca & tulis' : 'Hanya baca'}</Badge></td>
                    <td className="px-4 py-3">{key.lastUsedAt === null ? <span className="text-muted-foreground">Belum pernah</span> : formatMoment(key.lastUsedAt)}</td>
                    <td className="px-4 py-3 text-right">
                      {key.revokedAt === null
                        ? <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setRevoking(key)}>Cabut</Button>
                        : <Badge variant="outline">Dicabut</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="space-y-2 rounded-xl border bg-card p-4 text-sm">
        <p className="font-medium">Cara memakai, untuk pembuat sistem lain</p>
        <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs">{`curl ${window.location.origin}/api/v1/runs \\\n  -H "Authorization: Bearer <kunci API>"`}</pre>
        <p className="text-xs break-words text-muted-foreground">
          Tersedia: <code>/me</code>, <code>/workflows</code>, <code>/runs</code>, <code>/runs/:id/tasks/:kunci/complete</code>, dan <code>/datasets/:id/rows</code> di bawah <code>/api/v1</code>.
        </p>
      </div>
      <FormSheet
        open={open}
        onOpenChange={setOpen}
        title="Kunci API baru"
        description="Kunci bertindak dengan hak akun Anda, dan berhenti bekerja bila akun Anda dinonaktifkan."
        dirty={name !== '' || write}
        busy={busy}
        submitLabel="Buat kunci"
        onSubmit={() => void create()}
      >
        <div className="space-y-2">
          <Label htmlFor="ak-key-name">Nama</Label>
          <Input id="ak-key-name" required maxLength={80} value={name} placeholder="Mis. Integrasi ERP" onChange={(e) => setName(e.target.value)} />
        </div>
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox className="mt-0.5" checked={write} onCheckedChange={(checked) => setWrite(checked === true)} />
          <span>Boleh menulis<span className="block text-xs text-muted-foreground">Memulai eksekusi, mengisi tugas, menyelesaikan tugas, dan menambah baris data set.</span></span>
        </label>
      </FormSheet>
      <CopyOnce value={made} title="Kunci API siap" description="Salin sekarang dan simpan di tempat aman: kunci ini tidak bisa ditampilkan lagi." onClose={() => setMade(null)} />
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(next) => !next && setRevoking(null)}
        title={`Cabut kunci "${revoking?.name ?? ''}"?`}
        description="Sistem yang memakai kunci ini langsung kehilangan akses."
        confirmLabel="Cabut kunci"
        destructive
        onConfirm={async () => {
          await request(`${KEYS}/${revoking!.id}`, 'DELETE')
          setRevoking(null)
          await qc.invalidateQueries({ queryKey: [KEYS] })
          toast.success('Kunci API dicabut.')
        }}
      />
    </div>
  )
}

function Webhooks() {
  const qc = useQueryClient()
  const { data, error } = useQuery<Webhook[]>({ queryKey: [WEBHOOKS] })
  const [editing, setEditing] = useState<Webhook | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Webhook | null>(null)
  const [made, setMade] = useState<string | null>(null)
  const reload = () => qc.invalidateQueries({ queryKey: [WEBHOOKS] })

  if (error) return <Failure error={error} />
  if (!data) return <Skeleton className="h-32 w-full" />
  const add = <Button size="sm" onClick={() => setEditing('new')}><Plus className="size-4" />Tambah webhook</Button>
  return (
    <div className="space-y-3">
      {data.length === 0 ? (
        <EmptyState icon={WebhookIcon} title="Belum ada webhook" description="Kirim pemberitahuan ke sistem lain saat eksekusi dimulai atau selesai, dan saat tugas atau persetujuan diputuskan." action={add} />
      ) : (
        <>
          <div className="flex justify-end">{add}</div>
          {data.map((hook) => (
            <section key={hook.id} className="space-y-3 rounded-xl border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="flex flex-wrap items-center gap-2 font-medium">
                    {hook.name}
                    {!hook.active && <Badge variant="outline">Nonaktif</Badge>}
                  </h2>
                  <p className="text-xs break-all text-muted-foreground">{hook.url}</p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button variant="ghost" size="icon" aria-label={`Ubah webhook ${hook.name}`} onClick={() => setEditing(hook)}><Pencil className="size-4" /></Button>
                  <Button variant="ghost" size="icon" aria-label={`Hapus webhook ${hook.name}`} onClick={() => setDeleting(hook)}><Trash2 className="size-4 text-destructive" /></Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">{hook.events.map((event) => <Badge key={event} variant="secondary">{WEBHOOK_EVENT_LABELS[event]}</Badge>)}</div>
              <Deliveries hook={hook} />
            </section>
          ))}
        </>
      )}
      <p className="text-xs break-words text-muted-foreground">
        Untuk pembuat sistem penerima: setiap kiriman ditandatangani. <code>X-AlurKerja-Signature</code> berisi <code>sha256=</code> dan HMAC-SHA256 dari <code>{'<X-AlurKerja-Timestamp>.<isi>'}</code>. Kiriman yang gagal dicoba ulang, paling banyak tiga kali.
      </p>
      {editing && <WebhookSheet key={editing === 'new' ? 'new' : editing.id} hook={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={reload} onSecret={setMade} />}
      <CopyOnce value={made} title="Rahasia webhook" description="Salin sekarang: penerima memakainya untuk memeriksa tanda tangan, dan rahasia ini tidak bisa ditampilkan lagi." onClose={() => setMade(null)} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => !next && setDeleting(null)}
        title={`Hapus webhook "${deleting?.name ?? ''}"?`}
        description="Kiriman yang masih menunggu dan riwayatnya ikut dihapus."
        confirmLabel="Hapus webhook"
        destructive
        onConfirm={async () => {
          await request(`${WEBHOOKS}/${deleting!.id}`, 'DELETE')
          setDeleting(null)
          await reload()
          toast.success('Webhook dihapus.')
        }}
      />
    </div>
  )
}

function WebhookSheet({ hook, onClose, onSaved, onSecret }: { hook: Webhook | null; onClose: () => void; onSaved: () => Promise<void>; onSecret: (secret: string) => void }) {
  const [initial] = useState(() => (hook
    ? { name: hook.name, url: hook.url, events: hook.events, active: hook.active }
    : { name: '', url: '', events: [...WEBHOOK_EVENTS] as WebhookEvent[], active: true }))
  const [input, setInput] = useState(initial)
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    try {
      if (hook) await request(`${WEBHOOKS}/${hook.id}`, 'PUT', input)
      else onSecret((await request<{ secret: string }>(WEBHOOKS, 'POST', input)).secret)
      await onSaved()
      if (hook) toast.success('Webhook disimpan.')
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan webhook.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormSheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={hook ? 'Ubah webhook' : 'Webhook baru'}
      description="Isi kiriman menyebut eksekusi, tugas, dan pelakunya, tanpa jawaban isian."
      dirty={JSON.stringify(input) !== JSON.stringify(initial)}
      busy={busy}
      onSubmit={() => void save()}
    >
      <div className="space-y-2">
        <Label htmlFor="ak-hook-name">Nama</Label>
        <Input id="ak-hook-name" required maxLength={80} value={input.name} placeholder="Mis. ERP kantor" onChange={(e) => setInput({ ...input, name: e.target.value })} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="ak-hook-url">Alamat tujuan (https://…)</Label>
        <Input id="ak-hook-url" type="url" required maxLength={2000} value={input.url} placeholder="https://contoh.com/webhook" onChange={(e) => setInput({ ...input, url: e.target.value })} />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Kejadian yang dikirim</legend>
        {WEBHOOK_EVENTS.map((event) => (
          <label key={event} className="flex items-center gap-2.5 text-sm">
            <Checkbox
              checked={input.events.includes(event)}
              onCheckedChange={(checked) => setInput({ ...input, events: WEBHOOK_EVENTS.filter((e) => (e === event ? checked === true : input.events.includes(e))) })}
            />
            {WEBHOOK_EVENT_LABELS[event]}
          </label>
        ))}
      </fieldset>
      <label className="flex items-center gap-2.5 text-sm">
        <Switch checked={input.active} onCheckedChange={(active) => setInput({ ...input, active })} />
        Webhook aktif
      </label>
    </FormSheet>
  )
}

const DELIVERY = { pending: { label: 'Menunggu', variant: 'secondary' }, sent: { label: 'Terkirim', variant: 'default' }, failed: { label: 'Gagal', variant: 'destructive' } } as const

/** The last deliveries of a webhook, read when opened. */
function Deliveries({ hook }: { hook: Webhook }) {
  const url = `${WEBHOOKS}/${hook.id}`
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const { data, error, isFetching, refetch } = useQuery<WebhookDelivery[]>({ queryKey: [url], enabled: open })

  async function ping() {
    setBusy(true)
    try {
      await request(`${url}/ping`, 'POST')
      toast.success('Uji kirim masuk antrean. Segarkan untuk melihat hasilnya.')
      setOpen(true)
      if (open) await refetch()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim uji.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 border-t pt-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Tutup riwayat' : 'Riwayat kiriman'}</Button>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void ping()}><Send className="size-3.5" />Uji kirim</Button>
        {open && <Button variant="ghost" size="sm" disabled={isFetching} onClick={() => void refetch()}><RefreshCw className="size-3.5" />Segarkan</Button>}
      </div>
      {open && error && <Failure error={error} />}
      {open && data && (data.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada kiriman.</p> : (
        <ul className="divide-y rounded-lg border text-sm">
          {data.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <div>{WEBHOOK_EVENT_LABELS[d.event]}</div>
                <div className="text-xs break-words text-muted-foreground">
                  {formatMoment(d.createdAt)} · percobaan {d.attempts}{d.responseStatus !== null ? ` · HTTP ${d.responseStatus}` : ''}{d.lastError ? ` · ${d.lastError}` : ''}
                </div>
              </div>
              <Badge variant={DELIVERY[d.status].variant}>{DELIVERY[d.status].label}</Badge>
            </li>
          ))}
        </ul>
      ))}
    </div>
  )
}
