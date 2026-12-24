/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ImageUp, Trash2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { queryClient, request } from '@/ui/shared'
import { mediaUrl, SCREENSHOT_LIMITS, type Screenshot, type ScreenshotInput } from '../contract'

// The pictures on an app's page. Each is saved on its own, apart from the release editor's form around it.

const endpoint = (usecase: string) => `/api/admin/releases/${usecase}/screenshots`
const message = (error: unknown) => error instanceof Error ? error.message : 'Gagal menyimpan gambar.'

function KindSelect({ id, value, onChange }: { id: string; value: Screenshot['kind']; onChange: (kind: Screenshot['kind']) => void }) {
  return <Select value={value} onValueChange={kind => onChange(kind as Screenshot['kind'])}>
    <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
    <SelectContent><SelectItem value="hp">Layar HP</SelectItem><SelectItem value="laptop">Layar laptop</SelectItem></SelectContent>
  </Select>
}

function Item({ usecase, shot, disabled }: { usecase: string; shot: Screenshot; disabled: boolean }) {
  const saved: ScreenshotInput = { caption: shot.caption, kind: shot.kind, sort: shot.sort }
  const [draft, setDraft] = useState(saved)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  useEffect(() => { setDraft(saved) }, [shot.caption, shot.kind, shot.sort])
  const url = `${endpoint(usecase)}/${shot.id}`

  async function save() {
    setBusy(true)
    try { await request(url, 'PUT', draft); toast.success('Gambar disimpan.') }
    catch (error) { toast.error(message(error)) }
    finally { setBusy(false) }
  }

  return <div role="group" aria-label={shot.caption} className="space-y-3 rounded-lg border p-3">
    <img src={mediaUrl(shot.key)} alt={shot.caption} loading="lazy" className="max-h-64 max-w-full rounded-md border" />
    <div className="space-y-2">
      <Label htmlFor={`shot-caption-${shot.id}`}>Keterangan</Label>
      <Input id={`shot-caption-${shot.id}`} value={draft.caption} maxLength={SCREENSHOT_LIMITS.caption} onChange={event => setDraft({ ...draft, caption: event.target.value })} />
    </div>
    <div className="grid grid-cols-2 gap-3">
      <div className="space-y-2"><Label htmlFor={`shot-kind-${shot.id}`}>Jenis layar</Label><KindSelect id={`shot-kind-${shot.id}`} value={draft.kind} onChange={kind => setDraft({ ...draft, kind })} /></div>
      <div className="space-y-2"><Label htmlFor={`shot-sort-${shot.id}`}>Urutan</Label><Input id={`shot-sort-${shot.id}`} type="number" step={1} value={draft.sort} onChange={event => setDraft({ ...draft, sort: Math.trunc(Number(event.target.value) || 0) })} /></div>
    </div>
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" size="sm" disabled={disabled || busy || JSON.stringify(draft) === JSON.stringify(saved)} onClick={() => void save()}>Simpan gambar</Button>
      <Button type="button" variant="ghost" size="sm" disabled={disabled || busy} onClick={() => setAsking(true)}><Trash2 />Hapus</Button>
    </div>
    <ConfirmDialog open={asking} onOpenChange={setAsking} title="Hapus gambar ini?" description={shot.caption} confirmLabel="Hapus gambar" destructive
      onConfirm={async () => { await request(url, 'DELETE'); setAsking(false) }} />
  </div>
}

export function Screenshots({ usecase, screenshots, disabled }: { usecase: string; screenshots: Screenshot[]; disabled: boolean }) {
  const [caption, setCaption] = useState('')
  const [kind, setKind] = useState<Screenshot['kind']>('hp')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  async function add(chosen: File) {
    const form = new FormData()
    form.append('file', chosen)
    form.append('caption', caption)
    form.append('kind', kind)
    setBusy(true)
    try {
      const response = await fetch(endpoint(usecase), { method: 'POST', body: form })
      const body = await response.json().catch(() => ({})) as { error?: string }
      if (!response.ok) throw new Error(body.error ?? 'Gagal menyimpan gambar.')
      setCaption('')
      await queryClient.invalidateQueries()
      toast.success('Gambar ditambahkan.')
    } catch (error) { toast.error(message(error)) }
    finally { setBusy(false); if (file.current) file.current.value = '' }
  }

  // Enter in one of these fields must not save the release around them.
  return <fieldset className="space-y-3" onKeyDown={event => { if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault() }}>
    <legend className="text-sm font-medium">Tangkapan layar ({screenshots.length}/{SCREENSHOT_LIMITS.perApp})</legend>
    <p className="text-xs text-muted-foreground">Layar asli aplikasi dengan data rekaan, tanpa nama atau foto orang sungguhan. WebP dengan lebar paling besar 1200 piksel supaya ringan, maksimal 2 MB. Langsung tersimpan saat diunggah.</p>
    {screenshots.map(shot => <Item key={shot.id} usecase={usecase} shot={shot} disabled={disabled || busy} />)}
    {screenshots.length < SCREENSHOT_LIMITS.perApp && <div className="space-y-3 rounded-lg border border-dashed p-3">
      <div className="space-y-2">
        <Label htmlFor="shot-caption-new">Keterangan gambar baru</Label>
        <Input id="shot-caption-new" value={caption} maxLength={SCREENSHOT_LIMITS.caption} placeholder="Misalnya: Tagihan bulan ini per siswa" onChange={event => setCaption(event.target.value)} />
      </div>
      <div className="space-y-2"><Label htmlFor="shot-kind-new">Jenis layar</Label><KindSelect id="shot-kind-new" value={kind} onChange={setKind} /></div>
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={event => { const chosen = event.target.files?.[0]; if (chosen) void add(chosen) }} />
      <Button type="button" variant="outline" size="sm" disabled={disabled || busy || !caption.trim()} onClick={() => file.current?.click()}><ImageUp />{busy ? 'Mengunggah…' : 'Pilih gambar'}</Button>
    </div>}
  </fieldset>
}
