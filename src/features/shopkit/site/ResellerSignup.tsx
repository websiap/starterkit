/** @jsxImportSource react */
// Pendaftaran Reseller's form (`/daftar-reseller`), for a signed-in customer: phone, kecamatan, and staff's questions.
import { useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import type { District } from '../region-data'
import { SIGNUP_LIMITS, type SignupQuestion } from '../reseller-signup'
import { DistrictSearch } from './DistrictSearch'

export type ResellerIsland = { questions: SignupQuestion[]; phone: string }

function F({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label>{children}{error && <p className="text-sm text-destructive" role="alert">{error}</p>}</div>
}

export function ResellerSignup({ data }: { data: ResellerIsland }) {
  const [phone, setPhone] = useState(data.phone)
  const [district, setDistrict] = useState<District | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true); setError(''); setErrors({})
    try {
      const response = await fetch('/api/shopkit/reseller-application', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, district: district?.code ?? '', answers }) })
      const answer = await response.json().catch(() => ({})) as { ok?: true; error?: string; errors?: Record<string, string> }
      if (answer.ok) { location.reload(); return }
      if (answer.errors) setErrors(answer.errors); else setError(answer.error ?? 'Gagal mengirim pendaftaran.')
    } catch { setError('Gagal terhubung. Periksa koneksi.') }
    setBusy(false)
  }
  const field = (q: SignupQuestion) => {
    const id = `q-${q.id}`
    const value = answers[q.id] ?? ''
    const set = (v: string) => setAnswers((a) => ({ ...a, [q.id]: v }))
    return <F key={q.id} id={id} label={`${q.label}${q.required ? '' : ' (opsional)'}`} error={errors[`q:${q.id}`]}>
      {q.kind === 'textarea' ? <Textarea id={id} rows={3} maxLength={SIGNUP_LIMITS.answer} value={value} onChange={(e) => set(e.target.value)} />
        : q.kind === 'select' ? <select id={id} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs" value={value} onChange={(e) => set(e.target.value)}>
          <option value="">Pilih…</option>{q.options.map((o) => <option key={o} value={o}>{o}</option>)}</select>
        : <Input id={id} maxLength={SIGNUP_LIMITS.answer} value={value} onChange={(e) => set(e.target.value)} />}
    </F>
  }
  return <form className="space-y-4 rounded-xl border bg-card p-5" onSubmit={(e) => { e.preventDefault(); void submit() }}>
    <F id="phone" label="Telepon (WhatsApp)" error={errors.phone}><Input id="phone" type="tel" autoComplete="tel" maxLength={SIGNUP_LIMITS.phone} value={phone} onChange={(e) => setPhone(e.target.value)} /></F>
    <F id="district" label="Kecamatan, Kota, Provinsi" error={errors.district}><DistrictSearch id="district" value={district} onChange={setDistrict} invalid={!!errors.district} /></F>
    {data.questions.map(field)}
    {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Kirim Pendaftaran</Button>
  </form>
}
