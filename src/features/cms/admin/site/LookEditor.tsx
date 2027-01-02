/** @jsxImportSource react */
// The appearance (SPEC §7.3): color, font, footer text, contacts, and social links. The preview follows what is typed;
// visitors see it after "Simpan tampilan".
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { SiteSettings } from '@/features/cms/site/contract'
import { COLORS, DEFAULT_ACCENT, FONTS, SOCIALS, type Look } from '@/features/cms/site/look'
import { RequestError, request, useUnsaved } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { SitePreview } from './SitePreview'

export default function LookEditor() {
  const { data, error } = useQuery<SiteSettings>({ queryKey: ['/api/admin/site'] })
  if (error) return <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <p className="text-sm text-muted-foreground">Memuat…</p>
  return <LookForm initial={data.look} />
}

type Errors = Partial<Record<keyof Look, string>>
const FIELDS: { field: keyof Look; label: string; hint?: string; long?: boolean; type?: string }[] = [
  { field: 'name', label: 'Nama situs' },
  { field: 'footerText', label: 'Teks bagian bawah', long: true },
  { field: 'whatsapp', label: 'Nomor WhatsApp', hint: 'Dengan kode negara, misalnya 6281234567890.', type: 'tel' },
  { field: 'email', label: 'Email', type: 'email' },
  { field: 'address', label: 'Alamat', long: true },
  ...SOCIALS.map(([field, label]) => ({ field, label, hint: 'Alamat lengkap, diawali https://' })),
]

function LookForm({ initial }: { initial: Look }) {
  const [saved, setSaved] = useState(initial)
  const [look, setLook] = useState(initial)
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(look) !== JSON.stringify(saved)
  useUnsaved(dirty, busy)
  const set = (field: keyof Look, value: string) => {
    setLook(current => ({ ...current, [field]: value }))
    setErrors(({ [field]: _, ...rest }) => rest)
  }

  async function save() {
    setBusy(true)
    try {
      const next = await request<Look>('/api/admin/site/look', 'PUT', look)
      setSaved(next); setLook(next); setErrors({})
      toast.success('Tampilan disimpan. Pengunjung sudah melihatnya.')
    } catch (error) {
      const fields = error instanceof RequestError ? (error.data as { fields?: Errors } | undefined)?.fields : undefined
      setErrors(fields ?? {})
      toast.error(error instanceof RequestError ? error.message : 'Gagal menyimpan.')
      if (fields) requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
    } finally { setBusy(false) }
  }

  const choice = 'flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 has-checked:border-primary has-focus-visible:ring-2 has-focus-visible:ring-ring'

  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Tampilan</h1>
      <p className="text-sm text-muted-foreground">Warna, huruf, dan isi bagian bawah situs. Pratinjau berubah saat Anda mengubah isian.</p>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <Button disabled={!dirty || busy} onClick={() => void save()}>Simpan tampilan</Button>
      <Button variant="outline" disabled={!dirty || busy} onClick={() => { setLook(saved); setErrors({}) }}>Batalkan perubahan</Button>
      <p className="text-sm text-muted-foreground" role="status">{dirty ? 'Belum disimpan. Situs belum berubah.' : ''}</p>
    </div>
    <div className="grid gap-6 xl:grid-cols-2">
      <div className="min-w-0 space-y-4">
        <Card><CardHeader><CardTitle>Logo</CardTitle></CardHeader><CardContent>
          <p className="text-sm text-muted-foreground">Logo dan ikon diatur di <Link className="text-primary underline" to="/admin/brand">Logo &amp; aplikasi</Link>.</p>
        </CardContent></Card>
        <Card><CardContent className="space-y-3">
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">Warna utama</legend>
            <div className="flex flex-wrap gap-2">
              {COLORS.map(color => <label key={color.value} className={choice}>
                <input type="radio" name="accent" className="sr-only" checked={(look.accent || DEFAULT_ACCENT) === color.value}
                  onChange={() => set('accent', color.value)} />
                <span aria-hidden="true" className="size-5 rounded-full" style={{ background: color.value }} />{color.label}
              </label>)}
            </div>
            <Label className="flex items-center gap-3">Warna lain
              <input type="color" className="h-9 w-14 cursor-pointer rounded border bg-transparent" value={look.accent || DEFAULT_ACCENT}
                aria-invalid={!!errors.accent} onChange={event => set('accent', event.target.value)} />
            </Label>
            {errors.accent && <p className="text-sm text-destructive">{errors.accent}</p>}
            <p className="text-sm text-muted-foreground">Warna tulisan di atas warna ini diatur otomatis supaya tetap terbaca.</p>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">Huruf</legend>
            <div className="flex flex-wrap gap-2">
              {FONTS.map(font => <label key={font.value} className={choice}>
                <input type="radio" name="font" className="accent-primary" checked={look.font === font.value} onChange={() => set('font', font.value)} />
                {font.label}
              </label>)}
            </div>
          </fieldset>
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Isi, kontak, dan media sosial</CardTitle></CardHeader><CardContent className="space-y-4">
          {FIELDS.map(({ field, label, hint, long, type }) => {
            const props = {
              id: `look-${field}`, value: look[field], 'aria-invalid': !!errors[field],
              'aria-describedby': errors[field] || hint ? `look-${field}-note` : undefined,
            }
            return <div key={field} className="space-y-2">
              <Label htmlFor={props.id}>{label}</Label>
              {long ? <Textarea {...props} rows={2} maxLength={field === 'address' ? 300 : 500} onChange={event => set(field, event.target.value)} />
                : <Input {...props} type={type} maxLength={field === 'name' ? 80 : 200} onChange={event => set(field, event.target.value)} />}
              {(errors[field] || hint) && <p id={`look-${field}-note`} className={`text-sm ${errors[field] ? 'text-destructive' : 'text-muted-foreground'}`}>{errors[field] || hint}</p>}
            </div>
          })}
        </CardContent></Card>
      </div>
      <SitePreview value={{ look }} />
    </div>
  </div>
}
