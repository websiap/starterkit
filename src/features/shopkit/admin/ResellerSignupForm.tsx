/** @jsxImportSource react */
// Reseller > Formulir (`/admin/reseller/form`): opens or closes `/daftar-reseller`, its title and text, the group the
// approve dialog proposes, and the questions besides phone and kecamatan (always asked).
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ExternalLink, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { ResellerGroup } from '@/features/shopkit/customer'
import { SIGNUP_LIMITS, type SignupForm, type SignupQuestion, type SignupQuestionKind } from '@/features/shopkit/reseller-signup'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { Field, Select } from './fields'
import { RESELLER_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/reseller-form'
const KINDS: { value: SignupQuestionKind; label: string }[] = [{ value: 'text', label: 'Teks singkat' }, { value: 'textarea', label: 'Teks panjang' }, { value: 'select', label: 'Pilihan' }]

export default function ResellerSignupForm() {
  const { data } = useQuery<SignupForm>({ queryKey: [API] })
  const { data: groups = [] } = useQuery<ResellerGroup[]>({ queryKey: ['/api/admin/shopkit/resellers'] })
  const [form, setForm] = useState<SignupForm | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (data && !form) setForm(data) }, [data, form])
  if (!form) return null
  const set = <K extends keyof SignupForm>(key: K, value: SignupForm[K]) => setForm({ ...form, [key]: value })
  const setQ = (i: number, patch: Partial<SignupQuestion>) => set('questions', form.questions.map((q, k) => (k === i ? { ...q, ...patch } : q)))
  const move = (i: number, by: -1 | 1) => { const next = [...form.questions]; [next[i], next[i + by]] = [next[i + by]!, next[i]!]; set('questions', next) }
  async function save() {
    setBusy(true); setErrors({})
    try { setForm(await request<SignupForm>(API, 'PUT', form)); toast.success('Formulir disimpan.') }
    catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) setErrors(fields); else toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }
  return <div className="space-y-6">
    <PageHeader title="Reseller" description="Halaman tempat pelanggan mendaftar jadi reseller. Pendaftar harus masuk ke akun pelanggan dulu."
      actions={<>{form.enabled && <Button variant="outline" asChild><a href="/daftar-reseller" target="_blank" rel="noopener"><ExternalLink />Buka Halaman</a></Button>}
        <Button disabled={busy} onClick={() => void save()}>Simpan</Button></>} />
    <SectionNav links={RESELLER_LINKS} label="Menu reseller" />
    <div className="max-w-4xl space-y-6">
    <Card><CardContent className="space-y-4">
      <label className="flex items-center justify-between gap-3">
        <span><span className="block font-medium">Buka pendaftaran</span><span className="text-sm text-muted-foreground">Halaman /daftar-reseller aktif dan tautannya tampil di footer toko.</span></span>
        <Switch checked={form.enabled} onCheckedChange={(v) => set('enabled', v)} aria-label="Buka pendaftaran" />
      </label>
      <Field id="title" label="Judul halaman" error={errors.title}><Input id="title" maxLength={SIGNUP_LIMITS.title} value={form.title} onChange={(e) => set('title', e.target.value)} /></Field>
      <Field id="intro" label="Teks pembuka" error={errors.intro} hint="Misalnya keuntungan jadi reseller dan syaratnya.">
        <Textarea id="intro" rows={4} maxLength={SIGNUP_LIMITS.intro} value={form.intro} onChange={(e) => set('intro', e.target.value)} /></Field>
      <Field id="defaultGroup" label="Grup saat disetujui" error={errors.defaultGroupId} hint="Dipilihkan otomatis di dialog Setujui; tetap bisa diganti.">
        <Select id="defaultGroup" value={form.defaultGroupId === null ? '' : String(form.defaultGroupId)} onChange={(v) => set('defaultGroupId', v ? Number(v) : null)}
          options={[{ value: '', label: 'Pilih saat menyetujui' }, ...groups.map((g) => ({ value: String(g.id), label: g.name }))]} /></Field>
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Pertanyaan</CardTitle></CardHeader><CardContent className="space-y-3">
      <p className="text-sm text-muted-foreground">Nama dan email diambil dari akun. Telepon (WhatsApp) dan kecamatan selalu ditanyakan.</p>
      {form.questions.map((q, i) => <div key={i} className="space-y-3 rounded-lg border p-3">
        <div className="flex gap-2">
          <Input aria-label={`Pertanyaan ${i + 1}`} placeholder="Pertanyaan" maxLength={SIGNUP_LIMITS.label} value={q.label} onChange={(e) => setQ(i, { label: e.target.value })} />
          <div className="w-40 shrink-0"><Select id={`kind-${i}`} value={q.kind} options={KINDS} onChange={(v) => setQ(i, { kind: v as SignupQuestionKind })} /></div>
        </div>
        {q.kind === 'select' && <Textarea aria-label={`Pilihan pertanyaan ${i + 1}`} rows={3} placeholder="Satu pilihan per baris" value={q.options.join('\n')}
          onChange={(e) => setQ(i, { options: e.target.value.split('\n') })} />}
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={q.required} onCheckedChange={(v) => setQ(i, { required: v === true })} />Wajib diisi</label>
          <div className="flex">
            <Button size="icon" variant="ghost" className="size-8" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Naikkan"><ArrowUp /></Button>
            <Button size="icon" variant="ghost" className="size-8" disabled={i === form.questions.length - 1} onClick={() => move(i, 1)} aria-label="Turunkan"><ArrowDown /></Button>
            <Button size="icon" variant="ghost" className="size-8 text-destructive" onClick={() => set('questions', form.questions.filter((_, k) => k !== i))} aria-label="Hapus pertanyaan"><Trash2 /></Button>
          </div>
        </div>
      </div>)}
      {errors.questions && <p className="text-sm text-destructive" role="alert">{errors.questions}</p>}
      <Button variant="outline" size="sm" disabled={form.questions.length >= SIGNUP_LIMITS.questions}
        onClick={() => set('questions', [...form.questions, { id: '', label: '', kind: 'text', options: [], required: false }])}><Plus />Tambah Pertanyaan</Button>
    </CardContent></Card>
    </div>
  </div>
}
