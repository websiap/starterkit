/** @jsxImportSource react */
import { useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, ImagePlus, Moon, Sun, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { queryClient, request } from '@/ui/shared'
import { MAX_DISPLAY_SLIDES, SLIDE_MAX_BYTES, type CustomerDisplayConfig, type DisplayTheme } from '../../contract'

const fail = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')

function IdlePreview({ outletName, outletId, theme, welcomeText, tickerText, slideId }: {
  outletName: string
  outletId: number
  theme: DisplayTheme
  welcomeText: string
  tickerText: string
  slideId: number | null
}) {
  const dark = theme === 'dark'
  return <div className="space-y-2 lg:sticky lg:top-6">
    <p className="text-sm font-medium">Pratinjau layar diam</p>
    <div className={`overflow-hidden rounded-xl border shadow-xs ${dark ? 'bg-zinc-950 text-zinc-50' : 'bg-white text-zinc-900'}`}>
      <div className="relative aspect-video w-full overflow-hidden">
        {slideId !== null
          ? <img src={`/api/resto/outlets/${outletId}/customer-display/slides/${slideId}`} alt="Pratinjau slide promo" className="h-full w-full object-cover" />
          : <div className={`flex h-full w-full flex-col items-center justify-center p-6 text-center ${dark ? 'bg-zinc-900' : 'bg-muted/40'}`}>
            <p className="text-lg font-semibold">{outletName}</p>
            <p className="mt-1 text-xs opacity-75">{welcomeText || 'Selamat datang!'}</p>
          </div>}
        {slideId !== null && welcomeText.trim() && <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/40 to-transparent px-3 pt-8 pb-2.5 text-white">
          <p className="line-clamp-2 text-xs font-medium">{welcomeText}</p>
        </div>}
      </div>
      {tickerText.trim() && <div className="truncate bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">
        {tickerText}
      </div>}
    </div>
    <p className="text-xs text-muted-foreground">Saat kasir menambahkan pesanan, layar otomatis berganti ke daftar pesanan dan total pembayaran.</p>
  </div>
}

function ConfigForm({ outletId, outletName, initial }: { outletId: number; outletName: string; initial: CustomerDisplayConfig }) {
  const base = `/api/resto/outlets/${outletId}/customer-display`
  const [enabled, setEnabled] = useState(initial.enabled)
  const [theme, setTheme] = useState<DisplayTheme>(initial.theme)
  const [showItems, setShowItems] = useState(initial.showItems)
  const [thankYouSeconds, setThankYouSeconds] = useState(String(initial.thankYouSeconds))
  const [slideSeconds, setSlideSeconds] = useState(String(initial.slideSeconds))
  const [welcomeText, setWelcomeText] = useState(initial.welcomeText)
  const [tickerText, setTickerText] = useState(initial.tickerText)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      await request(base, 'PUT', {
        enabled,
        theme,
        showItems,
        thankYouSeconds: Number(thankYouSeconds),
        slideSeconds: Number(slideSeconds),
        welcomeText: welcomeText.trim(),
        tickerText: tickerText.trim(),
      })
      toast.success('Pengaturan layar pelanggan disimpan.')
    } catch (error) {
      fail(error)
    } finally {
      setBusy(false)
    }
  }

  async function uploadFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])]
    event.target.value = ''
    if (!files.length) return
    const remaining = MAX_DISPLAY_SLIDES - initial.slides.length
    const chosen = files.slice(0, remaining)
    if (files.length > remaining) toast.error(`Hanya ${remaining} slot gambar tersisa (maksimal ${MAX_DISPLAY_SLIDES}).`)
    setUploading(true)
    let added = 0
    try {
      for (const file of chosen) {
        if (file.size > SLIDE_MAX_BYTES) {
          toast.error(`${file.name}: ukuran maksimal 1,5 MB.`)
          continue
        }
        const form = new FormData()
        form.append('file', file)
        const res = await fetch(`${base}/slides`, { method: 'POST', body: form })
        if (!res.ok) {
          const body = await res.json().catch(() => ({})) as { error?: string }
          toast.error(body.error ?? `Gagal mengunggah ${file.name}.`)
          continue
        }
        added++
      }
      if (added > 0) {
        await queryClient.invalidateQueries({ queryKey: [base] })
        toast.success(`${added} gambar promo ditambahkan.`)
      }
    } finally {
      setUploading(false)
    }
  }

  async function moveSlide(slideId: number, direction: 'prev' | 'next') {
    try {
      await request(`${base}/slides/${slideId}`, 'PATCH', { direction })
    } catch (error) { fail(error) }
  }

  async function removeSlide(slideId: number) {
    try {
      await request(`${base}/slides/${slideId}`, 'DELETE')
      toast.success('Gambar promo dihapus.')
    } catch (error) { fail(error) }
  }

  return <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <form onSubmit={save} className="space-y-6">
      <Card>
        <CardHeader><CardTitle className="text-base">Tampilan</CardTitle></CardHeader>
        <CardContent className="space-y-5">
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3.5">
            <Checkbox checked={enabled} onCheckedChange={(v) => setEnabled(v === true)} className="mt-0.5" />
            <span className="space-y-0.5">
              <span className="block text-sm font-medium">Aktifkan layar pelanggan</span>
              <span className="block text-xs text-muted-foreground">Kalau dimatikan, tombol Layar Pelanggan hilang dari kasir dan layar terhubung hanya menampilkan layar diam.</span>
            </span>
          </label>

          <div className="space-y-2">
            <Label>Tema</Label>
            <div className="grid max-w-xs grid-cols-2 gap-2">
              <Button type="button" variant={theme === 'dark' ? 'default' : 'outline'} onClick={() => setTheme('dark')}>
                <Moon className="size-4" />Gelap
              </Button>
              <Button type="button" variant={theme === 'light' ? 'default' : 'outline'} onClick={() => setTheme('light')}>
                <Sun className="size-4" />Terang
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Gelap lebih nyaman dilihat di ruangan redup dan menghemat baterai tablet OLED.</p>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3.5">
            <Checkbox checked={showItems} onCheckedChange={(v) => setShowItems(v === true)} className="mt-0.5" />
            <span className="space-y-0.5">
              <span className="block text-sm font-medium">Tampilkan daftar pesanan</span>
              <span className="block text-xs text-muted-foreground">Pembeli bisa mengecek setiap item yang dipesan. Matikan kalau hanya ingin menampilkan total.</span>
            </span>
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="cd-thanks">Layar terima kasih (detik)</Label>
              <Input id="cd-thanks" type="number" inputMode="numeric" min={1} max={60} required value={thankYouSeconds} onChange={(e) => setThankYouSeconds(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cd-slide">Ganti slide tiap (detik)</Label>
              <Input id="cd-slide" type="number" inputMode="numeric" min={3} max={120} required value={slideSeconds} onChange={(e) => setSlideSeconds(e.target.value)} />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Sambutan & promo</CardTitle></CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="cd-welcome">Kalimat sambutan</Label>
            <Input id="cd-welcome" required maxLength={200} value={welcomeText} onChange={(e) => setWelcomeText(e.target.value)} placeholder="Selamat datang! Terima kasih sudah berkunjung." />
          </div>

          <div className="space-y-2">
            <Label htmlFor="cd-ticker">Teks promo berjalan</Label>
            <Textarea id="cd-ticker" rows={3} maxLength={500} value={tickerText} onChange={(e) => setTickerText(e.target.value)} placeholder="mis. Promo makan siang hemat 15% setiap Senin–Jumat pukul 11.00–14.00!" />
            <p className="text-xs text-muted-foreground">Bergulir di bagian bawah layar. Kosongkan untuk menyembunyikan.</p>
          </div>

          <div className="space-y-3">
            <Label>Slideshow saat layar diam ({initial.slides.length}/{MAX_DISPLAY_SLIDES})</Label>
            {initial.slides.length > 0 && <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {initial.slides.map((slide, idx) => <li key={slide.id} className="overflow-hidden rounded-lg border bg-muted/20">
                <img src={`${base}/slides/${slide.id}`} alt={`Slide ${idx + 1}`} className="aspect-video w-full object-cover" />
                <div className="flex items-center justify-between border-t px-1 py-1">
                  <div className="flex">
                    <Button type="button" variant="ghost" size="icon" className="size-7" disabled={idx === 0} aria-label="Geser ke kiri" onClick={() => void moveSlide(slide.id, 'prev')}><ChevronLeft className="size-3.5" /></Button>
                    <Button type="button" variant="ghost" size="icon" className="size-7" disabled={idx === initial.slides.length - 1} aria-label="Geser ke kanan" onClick={() => void moveSlide(slide.id, 'next')}><ChevronRight className="size-3.5" /></Button>
                  </div>
                  <Button type="button" variant="ghost" size="icon" className="size-7 text-destructive hover:text-destructive" aria-label="Hapus slide" onClick={() => void removeSlide(slide.id)}><Trash2 className="size-3.5" /></Button>
                </div>
              </li>)}
            </ul>}

            {initial.slides.length < MAX_DISPLAY_SLIDES && <>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(e) => void uploadFiles(e)} />
              <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()}
                className="flex w-full items-center gap-3 rounded-lg border border-dashed p-4 text-left transition-colors hover:bg-muted/40 disabled:opacity-50">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"><ImagePlus className="size-5" /></span>
                <span>
                  <span className="block text-sm font-medium">{uploading ? 'Mengunggah gambar…' : 'Tambah gambar promo'}</span>
                  <span className="block text-xs text-muted-foreground">Bisa pilih beberapa sekaligus. Format JPG/PNG/WebP, maks. 1,5 MB per gambar.</span>
                </span>
              </button>
            </>}
            <p className="text-xs text-muted-foreground">Tanpa gambar, layar diam menampilkan nama outlet dan kalimat sambutan.</p>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan Pengaturan Layar'}</Button>
      </div>
    </form>

    <IdlePreview
      outletName={outletName}
      outletId={outletId}
      theme={theme}
      welcomeText={welcomeText}
      tickerText={tickerText}
      slideId={initial.slides[0]?.id ?? null}
    />
  </div>
}

export default function CustomerDisplayPanel({ outletId, outletName }: { outletId: number; outletName: string }) {
  const url = `/api/resto/outlets/${outletId}/customer-display`
  const query = useQuery<{ config: CustomerDisplayConfig }>({ queryKey: [url] })
  if (query.isPending) return <Skeleton className="h-64 w-full" />
  if (query.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{query.error.message}</AlertDescription></Alert>
  const c = query.data.config
  return <ConfigForm
    key={`${c.enabled}-${c.theme}-${c.showItems}-${c.thankYouSeconds}-${c.slideSeconds}-${c.welcomeText}-${c.tickerText}`}
    outletId={outletId}
    outletName={outletName}
    initial={c}
  />
}
