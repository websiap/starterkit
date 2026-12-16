/** @jsxImportSource react */
// The installed app's identity (SPEC "Phase 5"): the company logo and the short name under the icon, with a preview
// of a phone's home screen. Used by the setup card on Beranda and by Pengelolaan > Logo & aplikasi. Workers cannot
// resize images, so the browser draws every PNG size here and the route only checks and stores them.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ImageUp, Info, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request, RequestError } from '@/ui/shared'
import { getPublicSettings, updatePublicSettings, useSiteTitle } from '@/ui/site'
import { APP_IDENTITY_NOTE, LOGO_SIZES, type LogoName } from '../contract'

const ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml'
const MAX_SOURCE = 5 * 1024 * 1024

/** `any` icons fill the square on transparency; `maskable` and `apple` sit on the background inside the safe zone. */
const LAYOUT: Record<LogoName, { background: boolean; scale: number }> = {
  'icon-192': { background: false, scale: 1 },
  'icon-512': { background: false, scale: 1 },
  'maskable-512': { background: true, scale: 0.66 },
  'apple-180': { background: true, scale: 0.8 },
}

function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Gambar tidak bisa dibaca. Pilih PNG, JPG, WebP, atau SVG.'))
    image.src = url
  }).finally(() => URL.revokeObjectURL(url)) as Promise<HTMLImageElement>
}

function draw(image: HTMLImageElement, size: number, background: string | null, scale: number): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')!
  if (background) { context.fillStyle = background; context.fillRect(0, 0, size, size) }
  const width = image.naturalWidth || size
  const height = image.naturalHeight || size
  const fit = (size * scale) / Math.max(width, height)
  const w = width * fit
  const h = height * fit
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, (size - w) / 2, (size - h) / 2, w, h)
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Gambar gagal diproses.')), 'image/png'))
}

const versionNow = () => { const value = getPublicSettings()['ruangtim.logo']; return typeof value === 'number' ? value : 0 }
const shortNameNow = () => { const value = getPublicSettings()['ruangtim.appShortName']; return typeof value === 'string' ? value : '' }

/** The home-screen preview: the icon as a phone masks it, and the name under it. */
function Preview({ src, name }: { src: string; name: string }) {
  return <div className="flex w-32 shrink-0 flex-col items-center gap-2 self-start rounded-2xl bg-gradient-to-b from-slate-700 to-slate-900 px-3 py-5" aria-label="Pratinjau di layar HP">
    <img src={src} alt="" className="size-14 rounded-[22%] bg-white object-cover shadow" />
    <span className="w-full truncate text-center text-xs text-white">{name}</span>
  </div>
}

export function AppIdentity({ onDone, onBusyChange }: { onDone?: () => void; onBusyChange?: (busy: boolean) => void }) {
  const company = useSiteTitle()
  const [version, setVersion] = useState(versionNow)
  const [shortName, setShortName] = useState(shortNameNow)
  const [file, setFile] = useState<File | null>(null)
  const [background, setBackground] = useState('#ffffff')
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const input = useRef<HTMLInputElement>(null)

  // The chosen image as the apple icon would look, before it is saved.
  useEffect(() => {
    if (!file) { setPreview(null); return }
    let url: string | null = null
    let live = true
    loadImage(file).then(image => draw(image, 180, background, LAYOUT['apple-180'].scale)).then(blob => {
      if (!live) return
      url = URL.createObjectURL(blob)
      setPreview(url)
    }, (error: unknown) => { if (live) { toast.error(error instanceof Error ? error.message : 'Gambar tidak bisa dibaca.'); setFile(null) } })
    return () => { live = false; if (url) URL.revokeObjectURL(url) }
  }, [file, background])

  const current = version > 0 ? `/logo/apple-180.png?v=${version}` : '/icons/apple-touch-icon.png'
  const shownName = shortName.trim() || company

  function choose(chosen: File | undefined) {
    if (!chosen) return
    if (chosen.size > MAX_SOURCE) { toast.error('Gambar lebih besar dari 5 MB.'); return }
    setFile(chosen)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (pending.current) return
    pending.current = true
    setBusy(true); onBusyChange?.(true)
    try {
      if (shortName.trim() !== shortNameNow()) {
        await request('/api/admin/settings/ruangtim-app', 'PUT', { changes: { 'ruangtim.appShortName': shortName.trim() } })
        updatePublicSettings({ 'ruangtim.appShortName': shortName.trim() })
      }
      if (file) {
        const image = await loadImage(file)
        const form = new FormData()
        for (const [name, size] of Object.entries(LOGO_SIZES) as [LogoName, number][]) {
          const layout = LAYOUT[name]
          form.append(name, await draw(image, size, layout.background ? background : null, layout.scale), `${name}.png`)
        }
        const response = await fetch('/api/admin/ruangtim/logo/upload', { method: 'POST', body: form })
        const data = await response.json() as { version?: number; error?: string }
        if (!response.ok || !data.version) throw new RequestError(data.error || 'Logo gagal disimpan.', response.status, data)
        updatePublicSettings({ 'ruangtim.logo': data.version })
        setVersion(data.version)
        setFile(null)
      }
      toast.success('Logo dan nama aplikasi disimpan.')
      onDone?.()
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') }
    finally { pending.current = false; setBusy(false); onBusyChange?.(false) }
  }

  async function remove() {
    if (pending.current) return
    pending.current = true
    setBusy(true); onBusyChange?.(true)
    try {
      await request('/api/admin/ruangtim/logo', 'DELETE')
      updatePublicSettings({ 'ruangtim.logo': 0 })
      setVersion(0)
      toast.success('Logo dihapus. Ikon bawaan dipakai lagi.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menghapus.') }
    finally { pending.current = false; setBusy(false); onBusyChange?.(false) }
  }

  const dirty = !!file || shortName.trim() !== shortNameNow()
  return <form onSubmit={save} aria-busy={busy}><fieldset disabled={busy} className="space-y-4">
    <Alert><Info /><AlertDescription>{APP_IDENTITY_NOTE}</AlertDescription></Alert>
    <div className="flex flex-col gap-5 sm:flex-row">
      <Preview src={preview ?? current} name={shownName} />
      <div className="min-w-0 flex-1 space-y-4">
        <div className="space-y-1.5">
          <Label>Logo</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={() => input.current?.click()}><ImageUp />{version > 0 || file ? 'Ganti gambar' : 'Pilih gambar'}</Button>
            {version > 0 && !file && <Button type="button" variant="ghost" disabled={busy} onClick={() => void remove()}><Trash2 />Hapus logo</Button>}
            {file && <span className="truncate text-sm text-muted-foreground">{file.name}</span>}
          </div>
          <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={event => { choose(event.target.files?.[0]); event.target.value = '' }} />
          <p className="text-xs text-muted-foreground">Gambar persegi paling bagus (PNG, JPG, WebP, atau SVG, paling besar 5 MB). Tanpa logo, ikon bawaan Ruang Tim yang dipakai.</p>
        </div>
        {file && <div className="flex items-center gap-2">
          <input id="logo-bg" type="color" value={background} onChange={event => setBackground(event.target.value)} className="h-9 w-12 cursor-pointer rounded border bg-transparent p-1" />
          <Label htmlFor="logo-bg" className="font-normal">Warna latar ikon (untuk HP yang memotong ikon jadi bulat)</Label>
        </div>}
        <div className="space-y-1.5">
          <Label htmlFor="app-short-name">Nama singkat aplikasi</Label>
          <Input id="app-short-name" value={shortName} onChange={event => setShortName(event.target.value)} maxLength={12} placeholder={company.slice(0, 12)} className="max-w-56" />
          <p className="text-xs text-muted-foreground">Tampil di bawah ikon, paling banyak 12 huruf. Kosongkan untuk memakai nama perusahaan.</p>
        </div>
      </div>
    </div>
    <div className="flex gap-2">
      <Button type="submit" disabled={busy || !dirty}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
      {onDone && <Button type="button" variant="ghost" disabled={busy} onClick={onDone}>Nanti saja</Button>}
    </div>
  </fieldset></form>
}
