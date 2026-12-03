/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { AlertTriangle, Copy, KeyRound } from 'lucide-react'
import { toast } from 'sonner'
import { LAUNCHER_CLOSE, LIMITS, type Product, type ProductSettings } from '@/features/feedback/contract'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RequestError, request, useUnsaved } from '@/ui/shared'

const CLOSE_LABELS: Record<ProductSettings['launcherClose'], string> = {
  none: 'Selalu tampil',
  collapse: 'Bisa diperkecil jadi tab "Bantuan"',
  hide: 'Bisa disembunyikan sampai halaman dimuat ulang',
}

const fieldErrors = (error: unknown) => (error instanceof RequestError ? (error.data as { errors?: Record<string, string> }).errors : undefined)
  ?? { form: error instanceof Error ? error.message : 'Gagal menyimpan.' }

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); toast.success('Disalin.') } catch { toast.error('Tidak bisa menyalin. Salin manual.') }
}

/** The product's Widget tab: on or off, the domains that may show it, the launcher, a live preview, and the install snippet. */
export function WidgetSettings({ product }: { product: Product }) {
  const s = product.settings
  const initial = { widgetEnabled: s.widgetEnabled, widgetDomains: product.widget_domains, launcherAlign: s.launcherAlign, launcherBottom: s.launcherBottom,
    launcherSide: s.launcherSide, launcherClose: s.launcherClose, greeting: s.greeting }
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  useUnsaved(dirty, busy)
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm(current => ({ ...current, [key]: value }))
  const snippet = `<script src="${location.origin}/widget.js?p=${product.slug}" async></script>
<script>
  window.FeedbackWidget = window.FeedbackWidget || []
  // Opsional, untuk pengguna yang sudah masuk (lihat tab SSO):
  // FeedbackWidget.push(['identify', '<token JWT dari server Anda>'])
</script>`

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || !dirty) return
    setBusy(true); setErrors({})
    try {
      const { widgetDomains, ...settings } = form
      await request(`/api/admin/feedback/products/${product.id}`, 'PUT', { widgetDomains, settings })
      toast.success('Tersimpan.')
    } catch (error) { setErrors(fieldErrors(error)) } finally { setBusy(false) }
  }

  const error = (key: string) => errors[key] ?? errors[`settings.${key}`]
  return <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
    <Card>
      <CardHeader><CardTitle>Widget</CardTitle><CardDescription>Tombol bantuan di situs atau aplikasi {product.name}: pesan ke tim, pusat bantuan, dan masukan.</CardDescription></CardHeader>
      <CardContent>
        <form onSubmit={save} className="max-w-xl space-y-5" noValidate>
          <label className="flex items-center gap-3 text-sm font-medium">
            <Switch checked={form.widgetEnabled} onCheckedChange={value => set('widgetEnabled', value)} />Widget aktif
          </label>
          <div className="space-y-2">
            <Label htmlFor="fb-domains">Domain widget</Label>
            <Textarea id="fb-domains" rows={4} value={form.widgetDomains} onChange={event => set('widgetDomains', event.target.value)} aria-invalid={Boolean(error('widgetDomains'))}
              placeholder={'https://app.contoh.id\nhttps://*.contoh.id'} className="font-mono text-sm" aria-describedby="fb-domains-help" />
            <p id="fb-domains-help" className="text-sm text-muted-foreground">Satu origin per baris, paling banyak {LIMITS.widgetDomains}. <code>https://*.contoh.id</code> berlaku untuk semua subdomain, tapi tidak untuk <code>https://contoh.id</code> sendiri.</p>
            {error('widgetDomains') && <p className="text-sm text-destructive">{error('widgetDomains')}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="fb-greeting">Sapaan</Label>
            <Input id="fb-greeting" value={form.greeting} maxLength={200} onChange={event => set('greeting', event.target.value)} aria-invalid={Boolean(error('greeting'))} />
            {error('greeting') && <p className="text-sm text-destructive">{error('greeting')}</p>}
          </div>
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-medium">Posisi tombol</legend>
            <div className="space-y-2">
              <Label htmlFor="fb-align">Sisi</Label>
              <select id="fb-align" value={form.launcherAlign} onChange={event => set('launcherAlign', event.target.value as 'left' | 'right')} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                <option value="right">Kanan</option><option value="left">Kiri</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="fb-bottom">Jarak bawah (px)</Label>
              <Input id="fb-bottom" type="number" min={0} max={200} value={form.launcherBottom} onChange={event => set('launcherBottom', Number(event.target.value))} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="fb-side">Jarak samping (px)</Label>
              <Input id="fb-side" type="number" min={0} max={200} value={form.launcherSide} onChange={event => set('launcherSide', Number(event.target.value))} />
            </div>
            {(error('launcherBottom') || error('launcherSide')) && <p className="text-sm text-destructive sm:col-span-3">{error('launcherBottom') ?? error('launcherSide')}</p>}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Tombol bisa ditutup</legend>
            {LAUNCHER_CLOSE.map(value => <label key={value} className="flex items-center gap-2 text-sm">
              <input type="radio" name="fb-close" value={value} checked={form.launcherClose === value} onChange={() => set('launcherClose', value)} className="accent-primary" />
              {CLOSE_LABELS[value]}
            </label>)}
          </fieldset>
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          <Button type="submit" disabled={busy || !dirty}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
        </form>
      </CardContent>
    </Card>
    <div className="space-y-6">
      <LauncherPreview product={product} form={form} />
      <Card>
        <CardHeader><CardTitle>Pasang</CardTitle><CardDescription>Tempel sebelum <code>&lt;/body&gt;</code> di setiap halaman yang menampilkan widget.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          {!product.widget_domains.trim() && <p className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />Belum ada domain widget: widget belum tampil di situs mana pun.</p>}
          <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs"><code>{snippet}</code></pre>
          <Button variant="outline" size="sm" onClick={() => void copy(snippet)}><Copy />Salin kode</Button>
        </CardContent>
      </Card>
    </div>
  </div>
}

/** What the launcher looks like with the unsaved choices, on a page-shaped box. */
function LauncherPreview({ product, form }: { product: Product; form: { launcherAlign: 'left' | 'right'; launcherBottom: number; launcherSide: number; launcherClose: string; widgetEnabled: boolean } }) {
  const scale = 0.5
  const side = form.launcherAlign
  return <Card>
    <CardHeader><CardTitle>Pratinjau</CardTitle><CardDescription>Skala 50%.</CardDescription></CardHeader>
    <CardContent>
      <div className="relative h-56 overflow-hidden rounded-lg border bg-[repeating-linear-gradient(0deg,var(--muted)_0_10px,transparent_10px_22px)]" aria-hidden="true">
        {form.widgetEnabled
          ? <>
              <span className="absolute grid size-7 place-items-center rounded-full text-white shadow-md" style={{ background: product.settings.color, bottom: form.launcherBottom * scale, [side]: form.launcherSide * scale }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
              </span>
              {form.launcherClose !== 'none' && <span className="absolute size-3 rounded-full bg-white text-[8px] leading-3 text-center shadow" style={{ bottom: (form.launcherBottom + 44) * scale, [side]: (form.launcherSide + 44) * scale }}>×</span>}
            </>
          : <span className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Widget mati</span>}
      </div>
    </CardContent>
  </Card>
}

/** A random secret of 48 base64url characters. */
const randomSecret = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(36)))).replace(/\+/g, '-').replace(/\//g, '_')

/** The product's SSO tab: the shared secret (write-only), the login URL, and how to sign a token. */
export function SsoSettings({ product }: { product: Product }) {
  const [secret, setSecret] = useState('')
  const [loginUrl, setLoginUrl] = useState(product.settings.ssoLoginUrl)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [clearing, setClearing] = useState(false)

  async function saveSecret(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setErrors({})
    try {
      await request(`/api/admin/feedback/products/${product.id}/sso`, 'PUT', { secret })
      setSecret('')
      toast.success('Secret SSO tersimpan. Simpan juga di server aplikasi Anda.')
    } catch (error) { setErrors(fieldErrors(error)) } finally { setBusy(false) }
  }
  async function saveLoginUrl(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setErrors({})
    try {
      await request(`/api/admin/feedback/products/${product.id}`, 'PUT', { settings: { ssoLoginUrl: loginUrl } })
      toast.success('Tersimpan.')
    } catch (error) { setErrors(fieldErrors(error)) } finally { setBusy(false) }
  }

  const example = `// Di server aplikasi ${product.name} (Node.js, paket "jose"):
import { SignJWT } from 'jose'
const token = await new SignJWT({ name: user.name, email: user.email })
  .setProtectedHeader({ alg: 'HS256' })
  .setSubject(String(user.id))
  .setAudience('${product.slug}')
  .setExpirationTime('5m')
  .sign(new TextEncoder().encode(process.env.FEEDBACK_SSO_SECRET))
// Di halaman: FeedbackWidget.push(['identify', token])`

  return <div className="space-y-6">
    <Card>
      <CardHeader>
        <CardTitle>Secret SSO</CardTitle>
        <CardDescription>Server aplikasi Anda menandatangani token pendek (HS256, <code>aud</code> = <code>{product.slug}</code>, berlaku paling lama 10 menit) dengan secret ini. Percakapan dan masukan tamu di browser itu pindah ke penggunanya.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="flex items-center gap-2 text-sm"><KeyRound className="size-4" aria-hidden="true" />{product.sso_configured ? 'Sudah diatur.' : 'Belum diatur: SSO mati.'}</p>
        <form onSubmit={saveSecret} className="flex max-w-xl flex-wrap items-start gap-2" noValidate>
          <div className="min-w-64 flex-1 space-y-1">
            <Label htmlFor="fb-sso-secret" className="sr-only">Secret baru</Label>
            <Input id="fb-sso-secret" value={secret} onChange={event => setSecret(event.target.value)} placeholder={product.sso_configured ? 'Secret baru (mengganti yang lama)' : 'Minimal 32 karakter'}
              autoComplete="off" spellCheck={false} className="font-mono" aria-invalid={Boolean(errors.secret || errors.form)} />
          </div>
          <Button type="button" variant="outline" onClick={() => setSecret(randomSecret())}>Buat acak</Button>
          <Button type="submit" disabled={busy || !secret}>{product.sso_configured ? 'Ganti' : 'Simpan'}</Button>
        </form>
        {secret && <p className="text-sm text-muted-foreground">Salin secret ini ke server aplikasi Anda sebelum menyimpan: setelah tersimpan, secret tidak bisa dilihat lagi.</p>}
        {(errors.secret || errors.form) && <p role="alert" className="text-sm text-destructive">{errors.secret ?? errors.form}</p>}
        {product.sso_configured && <>
          <Button variant="ghost" className="text-destructive" onClick={() => setClearing(true)}>Matikan SSO</Button>
          <ConfirmDialog open={clearing} onOpenChange={setClearing} destructive confirmLabel="Matikan" title="Matikan SSO?"
            description="Secret dihapus. Pengguna yang sudah masuk tetap tercatat; token baru ditolak sampai secret diatur lagi."
            onConfirm={() => request(`/api/admin/feedback/products/${product.id}/sso`, 'PUT', { secret: null })} />
        </>}
      </CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle>Halaman masuk</CardTitle><CardDescription>Ke mana tamu diarahkan saat produk tidak menerima tamu.</CardDescription></CardHeader>
      <CardContent>
        <form onSubmit={saveLoginUrl} className="flex max-w-xl flex-wrap gap-2" noValidate>
          <Input value={loginUrl} onChange={event => setLoginUrl(event.target.value)} placeholder="https://app.contoh.id/masuk" aria-label="URL login SSO" className="min-w-64 flex-1"
            aria-invalid={Boolean(errors['settings.ssoLoginUrl'])} />
          <Button type="submit" disabled={busy || loginUrl === product.settings.ssoLoginUrl}>Simpan</Button>
        </form>
        {errors['settings.ssoLoginUrl'] && <p className="mt-2 text-sm text-destructive">{errors['settings.ssoLoginUrl']}</p>}
      </CardContent>
    </Card>
    <Card>
      <CardHeader><CardTitle>Contoh token</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs"><code>{example}</code></pre>
        <Button variant="outline" size="sm" onClick={() => void copy(example)}><Copy />Salin contoh</Button>
      </CardContent>
    </Card>
  </div>
}
