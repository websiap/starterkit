/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, Monitor, Plus } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { queryClient, request } from '@/ui/shared'
import { SCREEN_KIND_LABELS, SCREEN_KINDS, SCREEN_NAME_MAX, type OutletScreen, type ScreenKind, type Station } from '../../contract'

const ONLINE_MS = 3 * 60_000
const fail = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')

function seen(screen: OutletScreen, now: number) {
  if (!screen.lastSeenAt) return 'Belum pernah tersambung'
  const minutes = Math.round((now - Date.parse(screen.lastSeenAt)) / 60_000)
  return minutes < 1 ? 'Aktif barusan' : minutes < 60 ? `Aktif ${minutes} menit lalu` : minutes < 48 * 60 ? `Aktif ${Math.round(minutes / 60)} jam lalu` : `Aktif ${Math.round(minutes / 1440)} hari lalu`
}

/** Pair and manage kiosk screens (kitchen display, waiter display, and customer display) for one outlet. */
export default function ScreensPanel({ outletId, waiterScreenEnabled = true, hideHeading = false }: {
  outletId: number
  waiterScreenEnabled?: boolean
  hideHeading?: boolean
}) {
  const base = `/api/resto/outlets/${outletId}`
  const screens = useQuery<{ screens: OutletScreen[] }>({ queryKey: [`${base}/screens`], refetchInterval: 30_000 })
  const stations = useQuery<{ stations: Station[] }>({ queryKey: [`${base}/stations`] })
  const [params, setParams] = useSearchParams()
  const [code, setCode] = useState(() => (params.get('code') ?? '').replace(/\D/g, '').slice(0, 6))
  const [name, setName] = useState('')
  const [kind, setKind] = useState<ScreenKind>('kitchen')
  const [stationIds, setStationIds] = useState<number[]>([])
  const [addingStation, setAddingStation] = useState(false)
  const [newStationName, setNewStationName] = useState('')
  const [busy, setBusy] = useState(false)
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null)
  const [revoking, setRevoking] = useState<OutletScreen | null>(null)
  const now = Date.now()

  const activeStations = stations.data?.stations.filter((s) => s.active) ?? []
  const error = screens.error ?? stations.error
  const hasWaiterScreen = screens.data?.screens.some((s) => !s.revoked && s.kind === 'waiter') ?? false
  const showWaiterHint = !waiterScreenEnabled && (kind === 'waiter' || hasWaiterScreen)

  function toggleNewStation(id: number, checked: boolean) {
    setStationIds((old) => checked ? [...old, id] : old.filter((x) => x !== id))
  }

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    try { await action(); toast.success(done); return true }
    catch (err) { fail(err); return false }
    finally { setBusy(false) }
  }

  async function enableWaiterFlow() {
    const ok = await run(
      () => request(`${base}/flow`, 'PUT', { waiterScreen: true }),
      'Layar pelayan diaktifkan pada alur pesanan.',
    )
    if (ok) void queryClient.invalidateQueries()
  }

  async function createStationInline() {
    const trimmed = newStationName.trim()
    if (!trimmed) return
    setBusy(true)
    try {
      const created = await request<{ station: Station }>(`${base}/stations`, 'POST', { name: trimmed })
      await queryClient.invalidateQueries({ queryKey: [`${base}/stations`] })
      setStationIds((old) => old.includes(created.station.id) ? old : [...old, created.station.id])
      setNewStationName('')
      setAddingStation(false)
      toast.success(`Stasiun "${created.station.name}" ditambahkan.`)
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  async function approve(event: FormEvent) {
    event.preventDefault()
    const ok = await run(
      () => request(`${base}/screens`, 'POST', { code, name, kind, stationIds: kind === 'kitchen' ? stationIds : [] }),
      `Layar "${name.trim()}" terpasang.`,
    )
    if (ok) {
      setCode('')
      setName('')
      setStationIds([])
      if (params.has('code')) {
        const next = new URLSearchParams(params)
        next.delete('code')
        setParams(next, { replace: true })
      }
    }
  }

  async function saveRename(event: FormEvent) {
    event.preventDefault()
    if (!renaming) return
    if (await run(() => request(`${base}/screens/${renaming.id}`, 'PATCH', { name: renaming.name }), 'Nama layar diubah.')) {
      setRenaming(null)
    }
  }

  async function toggleScreenStation(screen: OutletScreen, stationId: number, checked: boolean) {
    const next = checked ? [...screen.stationIds, stationId] : screen.stationIds.filter((id) => id !== stationId)
    await run(() => request(`${base}/screens/${screen.id}`, 'PATCH', { stationIds: next }), `Stasiun ${screen.name} disimpan.`)
  }

  return <section className="space-y-4" aria-labelledby={hideHeading ? undefined : 'screens-title'}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1">
        {!hideHeading && <h2 id="screens-title" className="text-lg font-semibold">Perangkat layar</h2>}
        <p className="text-sm text-muted-foreground">Buka <code>/layar</code> di TV, tablet dapur, konter pelayan, atau layar pelanggan tanpa login akun.</p>
      </div>
      <Button asChild variant="outline" size="sm">
        <a href="/layar" target="_blank" rel="noreferrer"><Monitor />Buka /layar<ExternalLink className="size-3.5" /></a>
      </Button>
    </div>

    {showWaiterHint && <Alert role="status">
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <span>Fitur <strong>Pakai layar pelayan</strong> sedang nonaktif di alur pesanan outlet ini, sehingga pesanan dari dapur langsung dianggap diantar.</span>
        <Button size="sm" disabled={busy} onClick={() => void enableWaiterFlow()}>Aktifkan layar pelayan</Button>
      </AlertDescription>
    </Alert>}

    <Card>
      <CardHeader>
        <CardTitle className="text-base">Pasangkan layar baru</CardTitle>
        <CardDescription>Pindai QR dari layar atau masukkan kode 6 angka. Kode berlaku 10 menit dan hanya bisa dipakai sekali.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={approve} className="space-y-4">
          <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-[150px_180px_1fr_auto] sm:items-end">
            <div className="grid gap-2">
              <Label htmlFor="screen-code">Kode dari layar</Label>
              <Input id="screen-code" inputMode="numeric" autoComplete="off" required pattern="\d{3} ?\d{3}" placeholder="123 456"
                value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, '').slice(0, 7))} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="screen-kind">Jenis layar</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as ScreenKind)}>
                <SelectTrigger id="screen-kind" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {SCREEN_KINDS.map((k) => <SelectItem key={k} value={k}>{SCREEN_KIND_LABELS[k]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="screen-name">Nama layar</Label>
              <Input id="screen-name" required maxLength={SCREEN_NAME_MAX} placeholder={kind === 'kitchen' ? 'mis. TV Dapur Utama' : kind === 'waiter' ? 'mis. Tablet Konter Ambil' : 'mis. Layar Kasir 1'}
                value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <Button type="submit">Pasangkan</Button>
          </fieldset>
          {kind === 'kitchen' && <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted-foreground">Stasiun yang ditampilkan (kosongkan untuk semua stasiun)</p>
              {!addingStation && <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={busy} onClick={() => setAddingStation(true)}>
                <Plus className="size-3.5" />Stasiun baru
              </Button>}
            </div>
            {activeStations.length > 0 && <ul className="flex flex-wrap gap-x-5 gap-y-2">
              {activeStations.map((s) => <li key={s.id} className="flex items-center gap-2">
                <Checkbox id={`new-screen-st-${s.id}`} checked={stationIds.includes(s.id)} disabled={busy} onCheckedChange={(v) => toggleNewStation(s.id, v === true)} />
                <Label htmlFor={`new-screen-st-${s.id}`} className="font-normal">{s.name}</Label>
              </li>)}
            </ul>}
            {addingStation && <div className="flex flex-wrap items-center gap-2 pt-1">
              <Input
                value={newStationName}
                onChange={(e) => setNewStationName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void createStationInline() } }}
                placeholder="Nama stasiun, mis. Bar atau Grill"
                maxLength={50}
                className="h-8 max-w-xs text-sm"
                autoFocus
                disabled={busy}
              />
              <Button type="button" size="sm" className="h-8" disabled={busy || !newStationName.trim()} onClick={() => void createStationInline()}>Tambah</Button>
              <Button type="button" size="sm" variant="ghost" className="h-8" disabled={busy} onClick={() => { setAddingStation(false); setNewStationName('') }}>Batal</Button>
            </div>}
          </div>}
        </form>
      </CardContent>
    </Card>

    {(screens.isPending || stations.isPending) && !error && <Skeleton className="h-24 w-full" />}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}

    {screens.data && <ul className="divide-y rounded-lg border">
      {!screens.data.screens.length
        ? <li className="px-4 py-6 text-center text-sm text-muted-foreground">Belum ada layar terpasang. Buka <code>/layar</code> di TV atau tablet untuk mendapatkan kode.</li>
        : screens.data.screens.map((screen) => {
          const live = !screen.revoked && screen.lastSeenAt !== null && now - Date.parse(screen.lastSeenAt) < ONLINE_MS
          return <li key={screen.id} className="space-y-3 px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {renaming?.id === screen.id
                ? <form onSubmit={saveRename} className="flex flex-1 gap-2">
                  <Label htmlFor={`rename-screen-${screen.id}`} className="sr-only">Nama baru</Label>
                  <Input id={`rename-screen-${screen.id}`} autoFocus required maxLength={SCREEN_NAME_MAX} value={renaming.name} onChange={(e) => setRenaming({ id: screen.id, name: e.target.value })} />
                  <Button type="submit" size="sm" disabled={busy}>Simpan</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(null)}>Batal</Button>
                </form>
                : <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className={screen.revoked ? 'text-muted-foreground line-through' : ''}>{screen.name}</strong>
                    <Badge variant="outline">{SCREEN_KIND_LABELS[screen.kind]}</Badge>
                    {screen.revoked ? <Badge variant="outline">Dicabut</Badge> : live ? <Badge>Online</Badge> : <Badge variant="secondary">Offline</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">{seen(screen, now)}</p>
                </div>}
              {renaming?.id !== screen.id && <div className="flex gap-1">
                {screen.revoked
                  ? <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => request(`${base}/screens/${screen.id}`, 'DELETE'), 'Layar dihapus dari daftar.')}>Hapus</Button>
                  : <>
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRenaming({ id: screen.id, name: screen.name })}>Ganti nama</Button>
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRevoking(screen)}>Cabut</Button>
                  </>}
              </div>}
            </div>
            {!screen.revoked && screen.kind === 'kitchen' && activeStations.length > 0 && <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-2.5 text-xs">
              <span className="text-muted-foreground">Stasiun{screen.stationIds.length === 0 ? ' (semua):' : ':'}</span>
              {activeStations.map((s) => <span key={s.id} className="flex items-center gap-1.5">
                <Checkbox id={`scr-${screen.id}-st-${s.id}`} checked={screen.stationIds.includes(s.id)} disabled={busy}
                  onCheckedChange={(v) => void toggleScreenStation(screen, s.id, v === true)} />
                <Label htmlFor={`scr-${screen.id}-st-${s.id}`} className="text-xs font-normal">{s.name}</Label>
              </span>)}
            </div>}
          </li>
        })}
    </ul>}
    {revoking && <FormDialog
      title={`Cabut layar "${revoking.name}"?`}
      description="Perangkat ini akan langsung terputus dan kembali menampilkan kode pemasangan baru."
      submit="Cabut layar"
      busyLabel="Mencabut…"
      destructive
      onClose={() => setRevoking(null)}
      onSubmit={async () => {
        await request(`${base}/screens/${revoking.id}`, 'PATCH', { revoked: true })
        toast.success(`Layar "${revoking.name}" dicabut.`)
        setRevoking(null)
      }}
    >
      <p className="text-sm text-muted-foreground">Anda dapat memasangkannya kembali kapan saja dengan kode baru dari layar tersebut.</p>
    </FormDialog>}
  </section>
}
