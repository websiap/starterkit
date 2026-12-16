/** @jsxImportSource react */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Check, Loader2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { siteTitle } from '@/features/site/title'
import { PageHeader } from '@/ui/page'
import { getPublicSettings } from '@/ui/site'
import { request, useUnsaved } from '@/ui/shared'
import { cn } from '@/ui/utils'
import type { Profile } from '../contract'
import { PROFILE_LIMITS, SOCIAL_KINDS, type SocialKind } from '../profile'
import { BACKGROUNDS, BUTTON_SHAPES, BUTTON_STYLES, FONTS, initialsOf, PRESETS, themeClass, themeVars, type Theme } from '../theme'
import { ImageField } from './ImageField'

const API = '/api/admin/kios/tampilan'
type Form = Omit<Profile, 'social'> & { social: Partial<Record<SocialKind, string>> }

const formOf = (p: Profile): Form => ({ ...p, social: Object.fromEntries(p.social.map((s) => [s.kind, s.url])) })

/** Applies the theme, name, and about to the preview's document at once, without saving (same origin). */
function preview(frame: HTMLIFrameElement | null, form: Form, fallbackName: string) {
  const doc = frame?.contentDocument
  if (!doc?.documentElement) return
  const root = doc.documentElement
  root.className = themeClass(form.theme)
  for (const [key, value] of Object.entries(themeVars(form.theme))) root.style.setProperty(key, value)
  const name = doc.querySelector('.k-head h1')
  if (name) name.textContent = form.name || fallbackName
  const initials = doc.querySelector('div.k-avatar')
  if (initials) initials.textContent = initialsOf(form.name || fallbackName)
  const about = doc.querySelector('.k-about')
  if (about) about.textContent = form.about
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <Card><CardHeader><CardTitle className="text-base">{title}</CardTitle>{description && <CardDescription>{description}</CardDescription>}</CardHeader><CardContent className="space-y-4">{children}</CardContent></Card>
}

/** A row of buttons choosing one value. */
function Choice<T extends string>({ label, options, value, onChange }: { label: string; options: Record<T, string>; value: T; onChange: (v: T) => void }) {
  return <div className="space-y-2" role="radiogroup" aria-label={label}>
    <p className="text-sm font-medium">{label}</p>
    <div className="flex flex-wrap gap-2">
      {(Object.entries(options) as [T, string][]).map(([v, text]) => <Button key={v} type="button" role="radio" aria-checked={value === v} size="sm" variant={value === v ? 'default' : 'outline'} onClick={() => onChange(v)}>{text}</Button>)}
    </div>
  </div>
}

function Color({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return <label htmlFor={id} className="flex items-center justify-between gap-3 rounded-lg border p-2 pl-3 text-sm">
    {label}
    <span className="flex items-center gap-2"><span className="font-mono text-xs text-muted-foreground">{value}</span>
      <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-8 w-10 cursor-pointer rounded border bg-transparent" /></span>
  </label>
}

export default function Tampilan() {
  const { data, error } = useQuery<Profile>({ queryKey: [API] })
  const [form, setForm] = useState<Form | null>(null)
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [version, setVersion] = useState(0)
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => { if (data && !form) { setForm(formOf(data)); setSaved(JSON.stringify(formOf(data))) } }, [data, form])
  const dirty = form !== null && JSON.stringify(form) !== saved
  useUnsaved(dirty, busy)
  const fallbackName = siteTitle(getPublicSettings())
  useEffect(() => { if (form) preview(frame.current, form, fallbackName) }, [form, fallbackName])

  if (error) return <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!form) return <div className="space-y-4"><Skeleton className="h-8 w-48" /><Skeleton className="h-64 w-full" /></div>

  const set = (changes: Partial<Form>) => setForm((f) => f && { ...f, ...changes })
  const setTheme = (changes: Partial<Theme>) => setForm((f) => {
    if (!f) return f
    const theme = { ...f.theme, ...changes }
    // A colour that differs from the chosen preset makes the theme `custom`.
    const colors = PRESETS[theme.preset]?.colors
    if (colors && (Object.keys(colors) as (keyof typeof colors)[]).some((k) => colors[k] !== theme[k])) theme.preset = 'custom'
    return { ...f, theme }
  })

  async function save() {
    if (!form) return
    setBusy(true)
    setFailure('')
    try {
      const profile = await request<Profile>(API, 'PUT', form)
      setForm(formOf(profile))
      setSaved(JSON.stringify(formOf(profile)))
      setVersion((v) => v + 1)
      toast.success('Tampilan disimpan.')
    } catch (e) { setFailure(e instanceof Error ? e.message : 'Gagal menyimpan.') } finally { setBusy(false) }
  }

  const t = form.theme
  return <div className="space-y-6 pb-20">
    <PageHeader title="Tampilan" description="Perubahan langsung terlihat di pratinjau. Simpan agar pengunjung melihatnya." />
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1 space-y-4">
        {failure && <Alert variant="destructive" role="alert"><AlertDescription>{failure}</AlertDescription></Alert>}
        <Section title="Profil">
          <div className="space-y-2"><Label htmlFor="avatar">Foto profil</Label><ImageField id="avatar" value={form.avatarKey} onChange={(k) => set({ avatarKey: k })} onError={setFailure} /></div>
          <div className="space-y-2"><Label htmlFor="banner">Banner</Label><ImageField id="banner" value={form.bannerKey} onChange={(k) => set({ bannerKey: k })} onError={setFailure} /><p className="text-xs text-muted-foreground">Ukuran yang pas 1200 × 400 px. Foto dan banner tampil di pratinjau setelah disimpan.</p></div>
          <div className="space-y-2"><Label htmlFor="name">Nama</Label><Input id="name" maxLength={PROFILE_LIMITS.name} value={form.name} placeholder={fallbackName} onChange={(e) => set({ name: e.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="about">Tentang</Label><Textarea id="about" maxLength={PROFILE_LIMITS.about} value={form.about} onChange={(e) => set({ about: e.target.value })} /><p className="text-xs text-muted-foreground">{form.about.length}/{PROFILE_LIMITS.about}</p></div>
        </Section>
        <Section title="Link sosial" description="Tampil sebagai ikon di bawah nama dan di blok Sosial. Kosongkan yang tidak dipakai.">
          <div className="grid gap-4 sm:grid-cols-2">
            {(Object.entries(SOCIAL_KINDS) as [SocialKind, string][]).map(([kind, label]) => <div key={kind} className="space-y-2">
              <Label htmlFor={`social-${kind}`}>{label}</Label>
              <Input id={`social-${kind}`} inputMode={kind === 'email' ? 'email' : 'url'} placeholder={kind === 'email' ? 'nama@contoh.id' : kind === 'whatsapp' ? 'https://wa.me/628…' : 'https://'}
                value={form.social[kind] ?? ''} onChange={(e) => set({ social: { ...form.social, [kind]: e.target.value } })} />
            </div>)}
          </div>
        </Section>
        <Section title="Tema" description="Pilih tema, lalu atur warnanya bila perlu.">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Tema">
            {Object.entries(PRESETS).map(([id, { label, colors }]) => <button key={id} type="button" role="radio" aria-checked={t.preset === id}
              onClick={() => setTheme({ ...colors, preset: id })} className={cn('rounded-lg border-2 p-1.5 text-xs', t.preset === id ? 'border-primary' : 'border-transparent hover:border-border')}>
              <span className="relative mb-1 block h-14 rounded-md" style={{ background: `linear-gradient(${colors.bg}, ${colors.bg2})` }}>
                <span className="absolute inset-x-2 bottom-3 h-2 rounded" style={{ background: colors.button }} />
                {t.preset === id && <Check className="absolute top-1 right-1 size-4 rounded-full bg-primary p-0.5 text-primary-foreground" />}
              </span>{label}
            </button>)}
          </div>
          {t.preset === 'custom' && <p className="text-xs text-muted-foreground">Warna diatur sendiri.</p>}
        </Section>
        <Section title="Latar">
          <Choice label="Jenis latar" options={BACKGROUNDS} value={t.background} onChange={(background) => setTheme({ background })} />
          {t.background === 'gambar' && <div className="space-y-2"><Label htmlFor="bg-image">Gambar latar</Label><ImageField id="bg-image" value={t.bgImageKey} onChange={(bgImageKey) => setTheme({ bgImageKey })} onError={setFailure} /></div>}
          <div className="grid gap-2 sm:grid-cols-2">
            <Color id="c-bg" label="Warna latar" value={t.bg} onChange={(bg) => setTheme({ bg })} />
            {(t.background === 'atas' || t.background === 'bawah') && <Color id="c-bg2" label="Warna gradasi" value={t.bg2} onChange={(bg2) => setTheme({ bg2 })} />}
            <Color id="c-text" label="Warna teks" value={t.text} onChange={(text) => setTheme({ text })} />
          </div>
        </Section>
        <Section title="Tombol">
          <Choice label="Gaya" options={BUTTON_STYLES} value={t.buttonStyle} onChange={(buttonStyle) => setTheme({ buttonStyle })} />
          <Choice label="Bentuk" options={BUTTON_SHAPES} value={t.buttonShape} onChange={(buttonShape) => setTheme({ buttonShape })} />
          <div className="grid gap-2 sm:grid-cols-2">
            <Color id="c-button" label="Warna tombol" value={t.button} onChange={(button) => setTheme({ button })} />
            <Color id="c-button-text" label="Teks tombol" value={t.buttonText} onChange={(buttonText) => setTheme({ buttonText })} />
          </div>
        </Section>
        <Section title="Huruf"><Choice label="Jenis huruf" options={FONTS} value={t.font} onChange={(font) => setTheme({ font })} /></Section>
      </div>
      <aside className="mx-auto w-[320px] max-w-full shrink-0 lg:sticky lg:top-20" aria-label="Pratinjau">
        <p className="mb-2 text-center text-xs text-muted-foreground">Pratinjau</p>
        <div className="overflow-hidden rounded-[2rem] border-8 border-foreground/80 bg-card">
          <iframe ref={frame} key={version} title="Pratinjau halaman" className="h-[580px] w-full" src={`/?pratinjau=${version}`} onLoad={() => preview(frame.current, form, fallbackName)} />
        </div>
      </aside>
    </div>
    <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 px-4 py-3 backdrop-blur md:left-[var(--sidebar-width,0px)]">
      <div className="mx-auto flex max-w-5xl items-center justify-end gap-3">
        {dirty && <span className="text-sm text-muted-foreground">Ada perubahan yang belum disimpan.</span>}
        <Button type="button" variant="outline" disabled={!dirty || busy} onClick={() => setForm(JSON.parse(saved) as Form)}>Batalkan</Button>
        <Button type="button" disabled={!dirty || busy} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}Simpan</Button>
      </div>
    </div>
  </div>
}
