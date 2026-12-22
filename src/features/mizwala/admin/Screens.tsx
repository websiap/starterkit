/** @jsxImportSource react */
// Layar: approve a TV by the code it shows (the TV's QR opens this page with the code filled in), then rename,
// give a TV its own look, revoke, or remove screens. A revoked TV keeps showing its content and shows a new code.
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { SCREEN_NAME_MAX, type Screen } from '../contract'
import { PALETTES, TEMPLATES } from '../lib/look'

const SCREENS = '/api/admin/mizwala/screens'
const selectClass = 'h-8 rounded-md border border-input bg-background px-2 text-xs'
const message = (error: unknown) => (error instanceof Error ? error.message : 'Gagal menyimpan.')
const ONLINE_MS = 6 * 60_000 // a paired TV asks at least every 5 minutes

function seen(screen: Screen, now: number) {
  if (!screen.lastSeenAt) return 'Belum pernah sinkron'
  const minutes = Math.round((now - Date.parse(screen.lastSeenAt)) / 60_000)
  return minutes < 1 ? 'Sinkron barusan' : minutes < 60 ? `Sinkron ${minutes} menit lalu` : minutes < 48 * 60 ? `Sinkron ${Math.round(minutes / 60)} jam lalu` : `Sinkron ${Math.round(minutes / 1440)} hari lalu`
}
const gigabytes = (bytes: number) => `${(bytes / 1e9).toFixed(bytes < 1e10 ? 1 : 0)} GB kosong`

/** One half of a TV's own look; "" follows the general setting. */
function LookSelect({ id, label, value, options, disabled, onChange }: { id: string; label: string; value: string | null; options: readonly { value: string; label: string }[]; disabled: boolean; onChange: (value: string | null) => void }) {
  return <div className="flex items-center gap-2"><Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
    <select id={id} className={selectClass} value={value ?? ''} disabled={disabled} onChange={event => onChange(event.target.value || null)}>
      <option value="">Ikuti pengaturan umum</option>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select></div>
}

export default function ScreensPage() {
  const [params] = useSearchParams()
  const { data, error } = useQuery<{ screens: Screen[] }>({ queryKey: [SCREENS], refetchInterval: 30_000 })
  const [code, setCode] = useState(() => (params.get('code') ?? '').replace(/\D/g, '').slice(0, 6))
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null)
  const now = Date.now()

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true)
    try { await action(); toast.success(done); return true } catch (failure) { toast.error(message(failure)); return false } finally { setBusy(false) }
  }
  const approve = async (event: FormEvent) => {
    event.preventDefault()
    if (await run(() => request(SCREENS, 'POST', { code, name }), `Layar "${name.trim()}" terpasang.`)) { setCode(''); setName('') }
  }
  const rename = async (event: FormEvent) => {
    event.preventDefault()
    if (renaming && await run(() => request(`${SCREENS}/${renaming.id}`, 'PATCH', { name: renaming.name }), 'Nama layar diubah.')) setRenaming(null)
  }

  const setLook = (screen: Screen, change: { template?: string | null; palette?: string | null }) =>
    void run(() => request(`${SCREENS}/${screen.id}`, 'PATCH', { look: { ...screen.look, ...change } }), `Tampilan "${screen.name}" diubah.`)

  return <div className="space-y-6">
    <div><p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground">MIZWALA</p><h1 className="text-3xl font-semibold tracking-tight">Layar</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Buka <code>/tv</code> di TV masjid. TV menampilkan kode 6 angka dan kode QR; pindai QR dengan HP ini atau ketik kodenya di bawah.</p></div>

    <Card>
      <CardHeader><CardTitle>Pasangkan layar</CardTitle><CardDescription>Kode berlaku 10 menit dan hanya bisa dipakai sekali.</CardDescription></CardHeader>
      <CardContent>
        <form onSubmit={approve}><fieldset disabled={busy} className="grid gap-3 sm:grid-cols-[180px_1fr_auto] sm:items-end">
          <div className="space-y-2"><Label htmlFor="pair-code">Kode dari TV</Label>
            <Input id="pair-code" inputMode="numeric" autoComplete="off" required pattern="\d{3} ?\d{3}" placeholder="123 456" value={code} onChange={event => setCode(event.target.value.replace(/[^\d ]/g, '').slice(0, 7))} /></div>
          <div className="space-y-2"><Label htmlFor="pair-name">Nama layar</Label>
            <Input id="pair-name" required maxLength={SCREEN_NAME_MAX} placeholder="TV ruang utama" value={name} onChange={event => setName(event.target.value)} /></div>
          <Button type="submit">Pasangkan</Button>
        </fieldset></form>
      </CardContent>
    </Card>

    <Card>
      <CardHeader><CardTitle>Daftar layar</CardTitle><CardDescription>Semua TV mengikuti <Link className="underline" to="/admin/mizwala/tampilan">Tampilan layar</Link>, kecuali yang template atau warnanya dipilih sendiri di sini. Layar yang dicabut tetap menampilkan konten terakhirnya, lalu menampilkan kode baru untuk dipasangkan lagi.</CardDescription></CardHeader>
      <CardContent>
        {error ? <p role="alert" className="text-sm text-destructive">{message(error)}</p> : !data ? <p role="status" className="text-sm text-muted-foreground">Memuat…</p> :
          <ul className="divide-y rounded-md border">{data.screens.length ? data.screens.map(screen => {
            const live = !screen.revoked && screen.lastSeenAt !== null && now - Date.parse(screen.lastSeenAt) < ONLINE_MS
            return <li key={screen.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-3 text-sm">
              {renaming?.id === screen.id
                ? <form onSubmit={rename} className="flex flex-1 gap-2"><Label htmlFor={`rename-${screen.id}`} className="sr-only">Nama baru</Label>
                    <Input id={`rename-${screen.id}`} autoFocus required maxLength={SCREEN_NAME_MAX} value={renaming.name} onChange={event => setRenaming({ id: screen.id, name: event.target.value })} />
                    <Button type="submit" size="sm" disabled={busy}>Simpan</Button><Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(null)}>Batal</Button></form>
                : <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2"><strong className={screen.revoked ? 'text-muted-foreground line-through' : ''}>{screen.name}</strong>
                      {screen.revoked ? <Badge variant="outline">Dicabut</Badge> : live ? <Badge>Online</Badge> : <Badge variant="secondary">Offline</Badge>}
                      {!screen.revoked && screen.lastSeenAt && <Badge variant="outline">{screen.upToDate ? 'Konten terbaru' : 'Konten lama'}</Badge>}</div>
                    <p className="text-xs text-muted-foreground">{[seen(screen, now), screen.storageFree !== null ? gigabytes(screen.storageFree) : null, screen.appVersion].filter(Boolean).join(' · ')}</p>
                    {!screen.revoked && <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1">
                      <LookSelect id={`template-${screen.id}`} label="Template" value={screen.look.template} options={TEMPLATES} disabled={busy} onChange={template => setLook(screen, { template })} />
                      <LookSelect id={`palette-${screen.id}`} label="Warna" value={screen.look.palette} options={PALETTES} disabled={busy} onChange={palette => setLook(screen, { palette })} />
                    </div>}
                  </div>}
              {renaming?.id !== screen.id && <div className="flex gap-1">{screen.revoked
                ? <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => request(`${SCREENS}/${screen.id}`, 'DELETE'), 'Layar dihapus dari daftar.')}>Hapus</Button>
                : <>
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRenaming({ id: screen.id, name: screen.name })}>Ganti nama</Button>
                    <Button variant="ghost" size="sm" disabled={busy} onClick={() => { if (window.confirm(`Cabut layar "${screen.name}"? TV tetap menampilkan konten terakhir sampai dipasangkan lagi.`)) void run(() => request(`${SCREENS}/${screen.id}`, 'PATCH', { revoked: true }), 'Layar dicabut.') }}>Cabut</Button>
                  </>}</div>}
            </li>
          }) : <li className="px-3 py-3 text-sm text-muted-foreground">Belum ada layar. Buka <code>/tv</code> di TV untuk mendapatkan kode.</li>}</ul>}
      </CardContent>
    </Card>
  </div>
}
