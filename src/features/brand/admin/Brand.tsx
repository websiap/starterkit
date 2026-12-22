/** @jsxImportSource react */
// "Logo & aplikasi": the logo (and a dark one), the icon, and how they show. Workers cannot resize images, so the
// browser draws every PNG here (an SVG logo becomes a PNG; the icon becomes its sizes) and the routes only check and
// store them. Uploaded SVG is never sent: served from this site, it could run script.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ImageUp, Info, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request, send, RequestError, useUnsaved } from '@/ui/shared'
import { updatePublicSettings, usePublicSettings, useSiteTitle } from '@/ui/site'
import { brandOf } from '../brand'
import { ICON_FILES, ICON_MIN_SIZE, ICON_NAMES, LOGO_MAX_BYTES, MASKABLE_SCALE, SVG_LOGO_HEIGHT, type BrandOptions, type IconName, type LogoKind } from '../contract'
import { BrandLogo } from '../Logo'
import { t } from '@/locale'

const ACCEPT = 'image/png,image/jpeg,image/webp,image/svg+xml'
const MAX_SOURCE = 5 * 1024 * 1024

/** `any` icons fill the square on transparency; `maskable` and the Apple icon sit on the background color. */
const LAYOUT: Record<IconName, { background: boolean; scale: number }> = {
  'icon-192': { background: false, scale: 1 },
  'icon-512': { background: false, scale: 1 },
  'icon-maskable': { background: true, scale: MASKABLE_SCALE },
  'apple-touch-icon': { background: true, scale: MASKABLE_SCALE },
  'favicon-32': { background: false, scale: 1 },
}

const isSvg = (file: File) => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)

function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(t('Gambar tidak bisa dibaca. Pilih PNG, JPG, WebP, atau SVG.')))
    image.src = url
  }).finally(() => URL.revokeObjectURL(url))
}

const toPng = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) =>
  canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error(t('Gambar gagal diproses.'))), 'image/png'))

/** The image centered in a square of `size`, scaled to `scale` of it, on `background` or transparency. */
function square(image: HTMLImageElement, size: number, background: string | null, scale: number) {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')!
  if (background) { context.fillStyle = background; context.fillRect(0, 0, size, size) }
  const width = image.naturalWidth || size
  const height = image.naturalHeight || size
  const fit = (size * scale) / Math.max(width, height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, (size - width * fit) / 2, (size - height * fit) / 2, width * fit, height * fit)
  return toPng(canvas)
}

/** The logo as it is stored: a raster file as chosen when small enough, otherwise a PNG at most 256 px high. */
async function logoBlob(file: File): Promise<Blob> {
  if (!isSvg(file) && file.size <= LOGO_MAX_BYTES) return file
  const image = await loadImage(file)
  const sourceHeight = image.naturalHeight || SVG_LOGO_HEIGHT
  const height = isSvg(file) ? SVG_LOGO_HEIGHT : Math.min(SVG_LOGO_HEIGHT, sourceHeight)
  const width = Math.max(1, Math.round((image.naturalWidth || sourceHeight) * height / sourceHeight))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, width, height)
  const blob = await toPng(canvas)
  if (blob.size > LOGO_MAX_BYTES) throw new Error(t('Logo masih lebih besar dari {size} KB. Pilih gambar yang lebih sederhana.', { size: LOGO_MAX_BYTES / 1024 }))
  return blob
}

/** Refuses an icon that is not square, or smaller than 512×512 (an SVG has no size to check). */
async function iconImage(file: File) {
  const image = await loadImage(file)
  const { naturalWidth: width, naturalHeight: height } = image
  if (width && height && width !== height) throw new Error(t('Ikon harus persegi (lebar sama dengan tinggi).'))
  if (!isSvg(file) && width < ICON_MIN_SIZE) throw new Error(t('Ikon paling kecil {iconMinSize}×{iconMinSize} piksel.', { iconMinSize: ICON_MIN_SIZE }))
  return image
}

async function upload(path: string, form: FormData) {
  const response = await send(path, { method: 'POST', body: form })
  const data = await response.json().catch(() => ({})) as { version?: number; error?: string }
  if (!response.ok || !data.version) throw new RequestError(data.error || t('Gagal menyimpan. Coba lagi.'), response.status, data)
  return data.version
}

/** An object URL for a blob, revoked when it changes or the page leaves. */
function useObjectUrl(blob: Blob | null) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!blob) { setUrl(null); return }
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return url
}

const VERSION_KEY = { logo: 'brand.logoVersion', 'logo-dark': 'brand.logoDarkVersion', icon: 'brand.iconVersion' } as const

/** A file field with "Unggah" and "Hapus". `onSave` throws an Indonesian message when the file cannot be used. */
function UploadCard({ title, description, current, onSave, onRemove, removeText, onPending, children }: {
  title: string
  description: ReactNode
  current: boolean
  onSave: (file: File) => Promise<void>
  onRemove: () => Promise<void>
  removeText: string
  /** Whether a chosen file waits to be uploaded (the page warns before leaving). */
  onPending: (pending: boolean) => void
  children?: (file: File | null) => ReactNode
}) {
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [key, setKey] = useState(0)
  useEffect(() => onPending(!!file || busy), [file, busy, onPending])
  function choose(chosen: File | undefined) {
    if (chosen && chosen.size > MAX_SOURCE) { toast.error(t('Gambar lebih besar dari 5 MB.')); setKey(value => value + 1); return }
    setFile(chosen ?? null)
  }
  async function save() {
    if (!file) return
    setBusy(true)
    try { await onSave(file); setFile(null); setKey(value => value + 1) }
    catch (error) { const message = error instanceof Error ? error.message : t('Gagal menyimpan.'); toast.error(message, { id: message }) }
    finally { setBusy(false) }
  }
  return <Card>
    <CardHeader><CardTitle>{title}</CardTitle><CardDescription>{description}</CardDescription></CardHeader>
    <CardContent className="space-y-4">
      {children?.(file)}
      <Input key={key} type="file" accept={ACCEPT} aria-label={t('Pilih {title}', { title: title.toLowerCase() })} disabled={busy} onChange={event => choose(event.target.files?.[0])} />
    </CardContent>
    <CardFooter className="justify-end gap-2">
      {current && <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirm(true)}><Trash2 />{t('Hapus')}</Button>}
      <Button type="button" disabled={!file || busy} onClick={save}><ImageUp />{busy ? t('Menyimpan…') : t('Unggah')}</Button>
    </CardFooter>
    <ConfirmDialog open={confirm} onOpenChange={setConfirm} title={t('Hapus {title}?', { title: title.toLowerCase() })} description={removeText} confirmLabel={t('Hapus')} destructive onConfirm={onRemove} />
  </Card>
}

/** The sidebar's header as it will look. */
function SidebarPreview({ logo, display, title }: { logo: { light: string; dark: string } | null; display: string; title: string }) {
  return <div className="flex h-12 items-center gap-2 rounded-lg border bg-sidebar px-2 text-sm" aria-label={t('Pratinjau menu samping')}>
    {logo ? <BrandLogo logo={logo} alt="" className="h-8 w-auto max-w-48 object-contain object-left" />
      : <div className="flex size-8 items-center justify-center rounded-lg bg-sidebar-primary font-bold text-sidebar-primary-foreground">{title.slice(0, 1)}</div>}
    {!(logo && display === 'logo') && <span className="truncate font-semibold">{title}</span>}
  </div>
}

export default function Brand() {
  const settings = usePublicSettings()
  const title = useSiteTitle()
  const brand = brandOf(settings)
  const [options, setOptions] = useState<BrandOptions>(() => ({
    logoDisplay: settings['brand.logoDisplay'] ?? 'logo-name',
    shortName: settings['brand.shortName'] ?? '',
    maskableColor: settings['brand.maskableColor'] ?? '#ffffff',
  }))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Record<string, boolean>>({})
  const pendingOf = useMemo(() => Object.fromEntries(['logo', 'logo-dark', 'icon'].map(part => [part, (value: boolean) => setPending(current => current[part] === value ? current : { ...current, [part]: value })])), [])
  const saved = { logoDisplay: settings['brand.logoDisplay'] ?? 'logo-name', shortName: settings['brand.shortName'] ?? '', maskableColor: settings['brand.maskableColor'] ?? '#ffffff' }
  const dirty = options.logoDisplay !== saved.logoDisplay || options.shortName.trim() !== saved.shortName || options.maskableColor.toLowerCase() !== saved.maskableColor.toLowerCase()
  useUnsaved(dirty || Object.values(pending).some(Boolean), busy)

  async function saveOptions(next: BrandOptions = options) {
    setErrors({})
    try {
      const result = await request<{ options: BrandOptions }>('/api/admin/brand/options', 'PUT', next)
      updatePublicSettings({ 'brand.logoDisplay': result.options.logoDisplay, 'brand.shortName': result.options.shortName, 'brand.maskableColor': result.options.maskableColor })
      setOptions(result.options)
    } catch (error) {
      if (error instanceof RequestError && error.status === 422) setErrors((error.data as { errors: Record<string, string> }).errors)
      throw error
    }
  }

  async function saveLogo(kind: LogoKind, file: File) {
    const form = new FormData()
    form.set('kind', kind)
    form.set('file', await logoBlob(file), 'logo')
    const version = await upload('/api/admin/brand/logo', form)
    updatePublicSettings({ [VERSION_KEY[kind]]: version })
    toast.success(kind === 'logo' ? t('Logo disimpan.') : t('Logo mode gelap disimpan.'))
  }

  async function saveIcon(file: File) {
    const image = await iconImage(file)
    const form = new FormData()
    for (const name of ICON_NAMES) {
      const { background, scale } = LAYOUT[name]
      form.set(name, await square(image, ICON_FILES[name], background ? options.maskableColor : null, scale), `${name}.png`)
    }
    const version = await upload('/api/admin/brand/icon', form)
    updatePublicSettings({ 'brand.iconVersion': version })
    // The maskable and Apple icons were drawn on this color: keep it saved with them.
    if (options.maskableColor.toLowerCase() !== saved.maskableColor.toLowerCase()) await saveOptions({ ...saved, maskableColor: options.maskableColor })
    toast.success(t('Ikon disimpan. Situs sekarang bisa dipasang sebagai aplikasi.'))
  }

  async function remove(part: keyof typeof VERSION_KEY, message: string) {
    await request(`/api/admin/brand/files/${part}`, 'DELETE')
    updatePublicSettings({ [VERSION_KEY[part]]: 0 })
    toast.success(message)
  }

  async function submitOptions() {
    setBusy(true)
    try { await saveOptions(); toast.success(t('Pengaturan logo disimpan.')) }
    catch (error) { if (!(error instanceof RequestError && error.status === 422)) toast.error(error instanceof Error ? error.message : t('Gagal menyimpan.')) }
    finally { setBusy(false) }
  }

  const shownName = options.shortName.trim() || title
  return <div className="max-w-3xl space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">{t('Logo & aplikasi')}</h1>
      <p className="text-sm text-muted-foreground">{t('Logo tampil di menu samping, halaman masuk, dan header situs. Ikon menjadi favicon dan ikon aplikasi saat situs dipasang di HP atau komputer.')}</p>
    </div>
    <Alert><Info /><AlertDescription>{t('Nama dan ikon ini menjadi nama dan ikon aplikasi saat situs dipasang. Atur sebelum orang mulai memasangnya: di Android perubahan baru muncul setelah beberapa hari, dan di iPhone/iPad aplikasi yang sudah terpasang tidak ikut berubah (harus dipasang ulang).')}</AlertDescription></Alert>

    <UploadCard title={t('Logo')} current={!!brand.logo} description={t('Bentuk bebas. PNG, JPG, WebP, atau SVG; paling besar 256 KB setelah diproses. SVG diubah menjadi PNG.')}
      onSave={file => saveLogo('logo', file)} onRemove={() => remove('logo', t('Logo dihapus.'))} removeText={t('Menu samping dan halaman masuk kembali menampilkan nama situs.')} onPending={pendingOf.logo!}>
      {file => <PendingLogo file={file} current={brand.logo?.light ?? null} />}
    </UploadCard>

    <UploadCard title={t('Logo mode gelap')} current={settings['brand.logoDarkVersion'] ? true : false} description={t('Opsional. Dipakai saat tema gelap; tanpa ini logo biasa yang dipakai.')}
      onSave={file => saveLogo('logo-dark', file)} onRemove={() => remove('logo-dark', t('Logo mode gelap dihapus.'))} removeText={t('Tema gelap kembali memakai logo biasa.')} onPending={pendingOf['logo-dark']!}>
      {file => <PendingLogo file={file} current={settings['brand.logoDarkVersion'] ? brand.logo?.dark ?? null : null} dark />}
    </UploadCard>

    <UploadCard title={t('Ikon')} current={!!brand.icon} description={t('Persegi, paling kecil {iconMinSize}×{iconMinSize} piksel (SVG boleh ukuran berapa saja). PNG, JPG, WebP, atau SVG.', { iconMinSize: ICON_MIN_SIZE })}
      onSave={saveIcon} onRemove={() => remove('icon', t('Ikon dihapus. Situs tidak lagi bisa dipasang sebagai aplikasi.'))} removeText={t('Favicon kembali ke bawaan, dan situs tidak lagi bisa dipasang sebagai aplikasi.')} onPending={pendingOf.icon!}>
      {file => <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="brand-color">{t('Warna latar ikon')}</Label>
          <div className="flex items-center gap-2"><Input id="brand-color" type="color" className="h-9 w-16 p-1" value={options.maskableColor} onChange={event => setOptions(value => ({ ...value, maskableColor: event.target.value }))} /><span className="text-sm text-muted-foreground">{t('Untuk HP yang memotong ikon menjadi bulat. Dipakai saat ikon diunggah.')}</span></div>
          {errors.maskableColor && <p className="text-sm text-destructive">{errors.maskableColor}</p>}
        </div>
        <IconPreview file={file} current={brand.icon} color={options.maskableColor} name={shownName} />
      </div>}
    </UploadCard>

    <Card>
      <CardHeader><CardTitle>{t('Tampilan')}</CardTitle><CardDescription>{t('Cara logo tampil di menu samping, dan nama di bawah ikon aplikasi.')}</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="brand-display">{t('Menu samping')}</Label>
          <Select value={options.logoDisplay} onValueChange={value => setOptions(current => ({ ...current, logoDisplay: value }))}>
            <SelectTrigger id="brand-display" className="w-full sm:w-64"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="logo-name">{t('Logo dan nama')}</SelectItem><SelectItem value="logo">{t('Logo saja')}</SelectItem></SelectContent>
          </Select>
          <SidebarPreview logo={brand.logo} display={options.logoDisplay} title={title} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="brand-short">{t('Nama singkat aplikasi')}</Label>
          <Input id="brand-short" maxLength={12} placeholder={title.slice(0, 12)} value={options.shortName} aria-invalid={!!errors.shortName} onChange={event => setOptions(value => ({ ...value, shortName: event.target.value }))} className="sm:w-64" />
          <p className="text-sm text-muted-foreground">{t('Tampil di bawah ikon, paling banyak 12 huruf. Kosongkan untuk memakai nama situs.')}</p>
          {errors.shortName && <p className="text-sm text-destructive">{errors.shortName}</p>}
        </div>
      </CardContent>
      <CardFooter className="justify-end gap-2">
        {dirty && <Button type="button" variant="outline" disabled={busy} onClick={() => { setOptions(saved); setErrors({}) }}>{t('Batalkan')}</Button>}
        <Button type="button" disabled={!dirty || busy} onClick={submitOptions}>{busy ? t('Menyimpan…') : t('Simpan')}</Button>
      </CardFooter>
    </Card>
  </div>
}

/** The chosen logo before it is saved, or the current one. */
function PendingLogo({ file, current, dark = false }: { file: File | null; current: string | null; dark?: boolean }) {
  const url = useObjectUrl(file)
  const src = url ?? current
  if (!src) return null
  return <div className={dark ? 'rounded-lg bg-neutral-900 p-4' : 'rounded-lg border bg-white p-4'}>
    <img src={src} alt={file ? t('Pratinjau logo baru') : t('Logo sekarang')} className="h-12 w-auto max-w-full object-contain" />
  </div>
}

/** The icon on a phone's home screen (masked by the phone) and as a favicon, before it is saved or as it is. */
function IconPreview({ file, current, color, name }: { file: File | null; current: ReturnType<typeof brandOf>['icon']; color: string; name: string }) {
  const [drawn, setDrawn] = useState<{ phone: Blob; favicon: Blob } | null>(null)
  useEffect(() => {
    if (!file) { setDrawn(null); return }
    let live = true
    iconImage(file).then(async image => ({ phone: await square(image, 180, color, MASKABLE_SCALE), favicon: await square(image, 32, null, 1) }))
      .then(result => { if (live) setDrawn(result) }, (error: unknown) => {
        if (!live) return
        setDrawn(null)
        // The same message as "Unggah" gives for this file: one toast (same id), not two.
        const message = error instanceof Error ? error.message : t('Gambar tidak bisa dibaca.')
        toast.error(message, { id: message })
      })
    return () => { live = false }
  }, [file, color])
  const phone = useObjectUrl(drawn?.phone ?? null) ?? current?.maskable ?? null
  const favicon = useObjectUrl(drawn?.favicon ?? null) ?? current?.favicon ?? null
  if (!phone) return null
  return <div className="flex flex-wrap items-start gap-6">
    <div className="flex w-32 flex-col items-center gap-2 rounded-2xl bg-gradient-to-b from-slate-700 to-slate-900 px-3 py-5" aria-label={t('Pratinjau di layar HP')}>
      <img src={phone} alt="" className="size-14 rounded-[22%] object-cover shadow" />
      <span className="w-full truncate text-center text-xs text-white">{name}</span>
    </div>
    {favicon && <div className="space-y-2" aria-label={t('Pratinjau favicon')}>
      <div className="flex items-center gap-2 rounded-t-lg border border-b-0 bg-muted px-3 py-2 text-xs"><img src={favicon} alt="" className="size-4" /><span className="max-w-40 truncate">{name}</span></div>
    </div>}
  </div>
}
