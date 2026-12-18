/** @jsxImportSource react */
import { useState } from 'react'
import { Calculator, Eraser, Loader, Power, PowerOff, Save } from 'lucide-react'
import { toast } from 'sonner'
import {
  CLEANUP_KEEP_MAX, cleanupText, MAINTENANCE_LIMITS, manageSupported,
  type CleanupInput, type CleanupResult, type Maintenance, type Site, type Snapshot,
} from '@/features/sites/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import { OldConnector } from './OldConnector'

// SPEC section 10: the site page's Perawatan tab, maintenance mode and cleanup. Each is a call to the site that the person waits
// for (no job): the answer comes back at once, and the stored snapshot already has it when the page asks again.

export function CareTab({ site, snapshot }: { site: Site; snapshot: Snapshot | null }) {
  if (!snapshot) return <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">Belum pernah disinkronkan.</p>
  const supported = manageSupported(snapshot)
  const ready = supported && site.status === 'connected'
  const { maintenance } = snapshot
  return <div className="space-y-4">
    {!supported && <OldConnector site={site} snapshot={snapshot} what="menyalakan mode pemeliharaan atau membersihkan situs" />}
    {supported && !ready && <p className="text-sm text-muted-foreground">Tindakan tersedia setelah situs terhubung dan tidak dijeda.</p>}
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {/* The words are the card's own state; a new state of the site (another person's switch, a sync) starts them over. */}
      <MaintenanceCard key={`${maintenance.on}\n${maintenance.title}\n${maintenance.message}`} site={site} maintenance={maintenance} ready={ready} />
      <CleanupCard site={site} ready={ready} />
    </div>
  </div>
}

function MaintenanceCard({ site, maintenance, ready }: { site: Site; maintenance: Maintenance; ready: boolean }) {
  const [title, setTitle] = useState(maintenance.title)
  const [message, setMessage] = useState(maintenance.message)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const dirty = title !== maintenance.title || message !== maintenance.message
  const filled = !!title.trim() && !!message.trim()

  /** Sets the switch and the words; throws what the dashboard answers when the site could not do it. */
  async function send(on: boolean, words: Pick<Maintenance, 'title' | 'message'>, done: string) {
    await request<Maintenance>(`/api/sites/${site.id}/maintenance`, 'POST', { on, title: words.title, message: words.message })
    toast.success(done)
  }
  async function act(on: boolean, words: Pick<Maintenance, 'title' | 'message'>, done: string) {
    setBusy(true)
    try { await send(on, words, done) } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.') } finally { setBusy(false) }
  }

  return <Card className="min-w-0">
    <CardHeader>
      <CardTitle className="flex flex-wrap items-center gap-2">Mode pemeliharaan <Badge variant={maintenance.on ? 'warning' : 'secondary'}>{maintenance.on ? 'Menyala' : 'Mati'}</Badge></CardTitle>
      <CardDescription>
        Pengunjung melihat halaman pesan di bawah (kode 503: sementara bagi mesin pencari). Administrator yang sudah login tetap melihat situs,
        dan WP Admin serta halaman login tetap berjalan.
      </CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="maintenance-title">Judul</Label>
        <Input id="maintenance-title" value={title} maxLength={MAINTENANCE_LIMITS.title} autoComplete="off" onChange={(event) => setTitle(event.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="maintenance-message">Pesan</Label>
        <Textarea id="maintenance-message" rows={3} value={message} maxLength={MAINTENANCE_LIMITS.message} onChange={(event) => setMessage(event.target.value)} />
      </div>
      <p className="text-xs text-muted-foreground">
        Plugin cache atau CDN di situs bisa tetap menyajikan halaman lama. Bersihkan cache situs setelah menyalakan atau mematikan mode ini.
        Pemantauan Jagawp tidak menganggap mode ini sebagai gangguan.
      </p>
      <div className="flex flex-wrap gap-2">
        {maintenance.on
          ? <Button disabled={!ready || busy} onClick={() => void act(false, maintenance, 'Mode pemeliharaan dimatikan. Situs tampil lagi untuk pengunjung.')}>
            {busy ? <Loader className="animate-spin" /> : <PowerOff />}Matikan
          </Button>
          : <Button disabled={!ready || busy || !filled} onClick={() => setAsking(true)}><Power />Nyalakan</Button>}
        {dirty && <Button variant="outline" disabled={!ready || busy || !filled} onClick={() => void act(maintenance.on, { title, message }, 'Pesan disimpan.')}>
          <Save />Simpan pesan
        </Button>}
      </div>
    </CardContent>
    <ConfirmDialog open={asking} onOpenChange={setAsking} title={`Nyalakan mode pemeliharaan di ${site.name}?`} confirmLabel="Nyalakan"
      description="Pengunjung langsung melihat halaman pemeliharaan sampai mode ini dimatikan. Administrator yang sudah login tetap melihat situs."
      onConfirm={() => send(true, { title, message }, 'Mode pemeliharaan menyala. Pengunjung melihat halaman pesan.')} />
  </Card>
}

/** Whether a count was taken for what the form says now: a changed option makes the count stale. */
const sameInput = (a: CleanupInput, b: CleanupInput | null) => !!b && a.revisions === b.revisions && a.transients === b.transients && a.spam === b.spam

function CleanupCard({ site, ready }: { site: Site; ready: boolean }) {
  const [revisions, setRevisions] = useState(true)
  const [keep, setKeep] = useState('5')
  const [transients, setTransients] = useState(true)
  const [spam, setSpam] = useState(true)
  const [counted, setCounted] = useState<{ input: CleanupInput; result: CleanupResult } | null>(null)
  const [counting, setCounting] = useState(false)
  const [running, setRunning] = useState(false)
  const [asking, setAsking] = useState(false)
  const [last, setLast] = useState('')

  const keepNumber = /^\d{1,4}$/.test(keep) ? Number(keep) : NaN
  const input: CleanupInput | null = (!revisions || keepNumber <= CLEANUP_KEEP_MAX) && (revisions || transients || spam)
    ? { revisions: revisions ? keepNumber : null, transients, spam } : null
  const fresh = counted && sameInput(counted.input, input) ? counted : null
  const total = fresh ? fresh.result.revisions + fresh.result.transients + fresh.result.spam : 0
  const check = (set: (value: boolean) => void) => (value: boolean | 'indeterminate') => set(value === true)

  async function count() {
    if (!input) return
    const query = new URLSearchParams()
    if (input.revisions !== null) query.set('revisions', String(input.revisions))
    if (input.transients) query.set('transients', '1')
    if (input.spam) query.set('spam', '1')
    setCounting(true); setLast('')
    try {
      setCounted({ input, result: await request<CleanupResult>(`/api/sites/${site.id}/cleanup?${query}`) })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.')
    } finally {
      setCounting(false)
    }
  }
  /** Deletes what the count showed, with the options it was taken for. Throws when the site could not do it (the dialog tells). */
  async function run() {
    if (!fresh) return
    setRunning(true)
    try {
      const result = await request<CleanupResult>(`/api/sites/${site.id}/cleanup`, 'POST', fresh.input)
      const text = cleanupText(result, fresh.input)
      setCounted(null)
      setLast(`${result.complete ? 'Dihapus' : 'Dihapus sebagian'}: ${text}.`)
      if (result.complete) toast.success(`Dihapus: ${text}.`)
      else toast.warning(`Dihapus sebagian: ${text}. Waktu habis sebelum semuanya selesai; hitung lagi lalu bersihkan lagi.`)
    } finally {
      setRunning(false)
    }
  }

  return <Card className="min-w-0">
    <CardHeader>
      <CardTitle>Bersihkan situs</CardTitle>
      <CardDescription>Hitung dulu apa yang akan dihapus, lalu bersihkan. Yang dihapus tidak bisa dikembalikan, jadi pastikan situs punya backup.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      <div className="space-y-2">
        <label className="flex items-start gap-2 text-sm">
          <Checkbox className="mt-0.5" checked={revisions} onCheckedChange={check(setRevisions)} />
          <span><span className="font-medium">Revisi</span><span className="block text-xs text-muted-foreground">Riwayat suntingan tiap pos dan halaman. Yang terbaru tetap disimpan.</span></span>
        </label>
        <div className="ml-6 flex flex-wrap items-center gap-2 text-sm">
          <Label htmlFor="cleanup-keep" className="font-normal">Simpan</Label>
          <Input id="cleanup-keep" type="number" inputMode="numeric" min={0} max={CLEANUP_KEEP_MAX} className="w-20" value={keep} disabled={!revisions}
            aria-invalid={revisions && !(keepNumber <= CLEANUP_KEEP_MAX)} onChange={(event) => setKeep(event.target.value.trim())} />
          <span className="text-muted-foreground">revisi terbaru per pos</span>
        </div>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <Checkbox className="mt-0.5" checked={transients} onCheckedChange={check(setTransients)} />
        <span><span className="font-medium">Transient kedaluwarsa</span><span className="block text-xs text-muted-foreground">Data cache sementara WordPress yang sudah lewat waktunya.</span></span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <Checkbox className="mt-0.5" checked={spam} onCheckedChange={check(setSpam)} />
        <span><span className="font-medium">Komentar spam</span><span className="block text-xs text-muted-foreground">Komentar yang sudah ditandai spam.</span></span>
      </label>

      {fresh && <p role="status" className="rounded-lg border bg-muted/40 p-3 text-sm">
        {total ? <>Akan dihapus: <b>{cleanupText(fresh.result, fresh.input)}</b>.</> : 'Tidak ada yang perlu dibersihkan.'}
      </p>}
      {last && <p role="status" className="text-sm text-muted-foreground">{last}</p>}

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={!ready || !input || counting || running} onClick={() => void count()}>
          {counting ? <Loader className="animate-spin" /> : <Calculator />}Hitung
        </Button>
        <Button variant="destructive" disabled={!ready || !fresh || total === 0 || running} onClick={() => setAsking(true)}><Eraser />Bersihkan</Button>
      </div>
    </CardContent>
    <ConfirmDialog open={asking} onOpenChange={setAsking} destructive confirmLabel="Bersihkan" title={`Bersihkan ${site.name}?`}
      description={fresh && `Dihapus dari situs: ${cleanupText(fresh.result, fresh.input)}. Yang dihapus tidak bisa dikembalikan, jadi pastikan situs punya backup.`}
      onConfirm={run}>
      {running && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader className="size-4 animate-spin" />Membersihkan. Situs besar bisa memakan waktu sampai satu menit.</p>}
    </ConfirmDialog>
  </Card>
}
