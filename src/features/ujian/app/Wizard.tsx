/** @jsxImportSource react */
// The first run (SPEC 4): what kind of institution, who it is, and where to start.
import { useState, type FormEvent, type ReactNode } from 'react'
import { Building2, ChevronRight, FlaskConical, GraduationCap, ImagePlus, Library, School, Users } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { BrandLogo } from '@/features/brand/Logo'
import { brandOf } from '@/features/brand/brand'
import { APP_NAME } from '@/app.config'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Link } from 'react-router-dom'
import { getPublicSettings, updatePublicSettings, usePublicSettings } from '@/ui/site'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { KINDS, ZONES, defaultEntry, newExamSettings, type Kind } from '../kinds'

const ICONS = { school: School, course: GraduationCap, general: Building2 }
const STEPS = ['Jenis lembaga', 'Identitas', 'Mulai']
const save = async (changes: Record<string, unknown>) => updatePublicSettings((await request<{ settings: Record<string, never> }>('/api/ujian/setup', 'POST', changes)).settings)

export default function Wizard() {
  const saved = getPublicSettings(), named = saved['site.title'] !== undefined && saved['site.title'] !== APP_NAME
  const [step, setStep] = useState(named ? 2 : 0), [kind, setKind] = useState<Kind | null>(named ? saved['ujian.kind'] as Kind : null)
  const [name, setName] = useState(named ? saved['site.title']! : ''), [city, setCity] = useState(saved['ujian.city'] ?? ''), [zone, setZone] = useState<string>(saved['ujian.timezone'] ?? 'WIB')
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), navigate = useNavigate()
  const logo = brandOf(usePublicSettings()).logo
  const to = (next: number) => { setError(''); setStep(next); scrollTo(0, 0) }
  async function run(work: () => Promise<void>) { if (busy) return; setBusy(true); setError(''); try { await work() } catch (reason) { setError(reason instanceof Error ? reason.message : 'Gagal menyimpan.') } finally { setBusy(false) } }
  const identity = (event: FormEvent) => { event.preventDefault(); if (!name.trim()) return setError('Nama lembaga wajib diisi.'); void run(async () => { await save({ kind, name, city, timezone: zone }); to(2) }) }
  const finish = (path: string, sample = false) => run(async () => { if (sample) await request('/api/ujian/sample', 'POST', {}); await save({ ready: true }); navigate(path) })
  const foot = (next: ReactNode) => <div className="flex justify-between gap-2 pt-2">{step > 0 ? <Button type="button" variant="outline" className="h-11" onClick={() => to(step - 1)}>Kembali</Button> : <span />}{next}</div>
  const alert = error && <p role="alert" className="text-sm text-destructive">{error}</p>
  const participant = kind ? KINDS[kind].words.participant.toLowerCase() : 'peserta'
  return <div className="mx-auto max-w-2xl space-y-6">
    <ol className="flex items-center gap-2 text-sm" aria-label="Langkah">{STEPS.map((label, i) => <li key={label} aria-current={i === step ? 'step' : undefined} className={cn('flex items-center gap-2', i === step ? 'font-medium' : 'text-muted-foreground', i < 2 && 'after:h-px after:w-6 after:bg-border sm:after:w-12')}><span className={cn('flex size-6 items-center justify-center rounded-full text-xs', i <= step ? 'bg-primary text-primary-foreground' : 'bg-muted')}>{i < step ? '✓' : i + 1}</span><span className={i === step ? '' : 'sr-only sm:not-sr-only'}>{label}</span></li>)}</ol>
    {step === 0 && <>
      <Title title="Untuk apa RuangUjian dipakai?">Ini mengatur sebutan dan bawaan ujian baru. Semua fitur tetap ada, dan bisa diganti kapan saja.</Title>
      <div className="grid gap-3" role="radiogroup" aria-label="Jenis lembaga">{(Object.keys(KINDS) as Kind[]).map(key => { const Icon = ICONS[key]; return <button key={key} type="button" role="radio" aria-checked={kind === key} onClick={() => setKind(key)} className={cn('flex items-center gap-4 rounded-xl border bg-card p-4 text-left outline-none hover:border-primary/50 focus-visible:ring-[3px] focus-visible:ring-ring/50', kind === key && 'border-primary ring-1 ring-primary')}>
        <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="size-5" /></span><span><b className="block">{KINDS[key].label}</b><span className="text-sm text-muted-foreground">{KINDS[key].hint}</span></span></button> })}</div>
      {kind && <Defaults kind={kind} />}
      {foot(<Button className="h-11 px-6" disabled={!kind} onClick={() => to(1)}>Lanjut</Button>)}
    </>}
    {step === 1 && <form className="space-y-5" onSubmit={identity} noValidate>
      <Title title="Identitas lembaga">Muncul di halaman ujian dan kepala dokumen cetak.</Title>
      <div className="space-y-2"><Label htmlFor="org">Nama lembaga</Label><Input id="org" className="h-11 bg-card" maxLength={80} value={name} onChange={event => { setName(event.target.value); setError('') }} autoComplete="organization" aria-invalid={error === 'Nama lembaga wajib diisi.' || undefined} />{alert}</div>
      <div className="space-y-2"><Label htmlFor="city">Kota (boleh kosong)</Label><Input id="city" className="h-11 bg-card" maxLength={60} value={city} onChange={event => setCity(event.target.value)} autoComplete="address-level2" /></div>
      <fieldset className="space-y-2"><legend className="mb-2 text-sm font-medium">Zona waktu</legend><div className="grid gap-2 sm:grid-cols-3">{Object.entries(ZONES).map(([key, { where }]) => <label key={key} className="flex cursor-pointer items-center gap-3 rounded-lg border bg-card p-3 has-checked:border-primary has-checked:ring-1 has-checked:ring-primary"><input type="radio" name="zone" className="size-4 accent-primary" checked={zone === key} onChange={() => setZone(key)} /><span><b className="block text-sm">{key}</b><span className="text-xs text-muted-foreground">{where}</span></span></label>)}</div></fieldset>
      <div className="flex items-center gap-3 rounded-lg border bg-card p-3"><span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border">{logo ? <BrandLogo logo={logo} alt="Logo" className="size-full object-contain" /> : <ImagePlus className="size-5 text-muted-foreground" />}</span><p className="text-sm text-muted-foreground">Logo bisa dipasang kapan saja di <Link to="/admin/brand" className="underline underline-offset-4">Logo & aplikasi</Link>.</p></div>
      {foot(<Button type="submit" className="h-11 px-6" disabled={busy}>{busy ? 'Menyimpan…' : 'Lanjut'}</Button>)}
    </form>}
    {step === 2 && <>
      <Title title="Mau mulai dari mana?">{name} sudah siap. Pilih satu; yang lain bisa menyusul.</Title>
      <div className="grid gap-3">
        <Start icon={<FlaskConical />} title="Coba dengan contoh" main busy={busy} onClick={() => void finish('/app', true)}>Satu bank soal, satu ujian, dan satu sesi yang sudah dibuka. Bisa dihapus sekali tekan.</Start>
        <Start icon={<Library />} title="Buat bank soal" busy={busy} onClick={() => void finish('/app/soal')}>Tulis soal, atau impor dari Word dan Excel.</Start>
        <Start icon={<Users />} title={`Tambah ${participant}`} busy={busy} onClick={() => void finish('/app/peserta')}>Impor daftar {participant} dari Excel, atau tulis satu per satu.</Start>
      </div>
      {alert}
      {foot(<Button variant="ghost" className="h-11" disabled={busy} onClick={() => void finish('/app')}>Lewati</Button>)}
    </>}
  </div>
}
const Title = ({ title, children }: { title: string; children: ReactNode }) => <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">{title}</h1><p className="text-muted-foreground">{children}</p></div>
function Start({ icon, title, main = false, busy, onClick, children }: { icon: ReactNode; title: string; main?: boolean; busy: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" disabled={busy} onClick={onClick} className={cn('flex w-full items-center gap-4 rounded-xl border bg-card p-4 text-left outline-none hover:border-primary/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-60', main && 'border-primary')}>
    <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary [&_svg]:size-5">{icon}</span><span className="flex-1"><b className="block">{title}</b><span className="text-sm text-muted-foreground">{children}</span></span><ChevronRight className="size-5 text-muted-foreground" /></button>
}
function Defaults({ kind }: { kind: Kind }) {
  const { participant, group, subject, teacher } = KINDS[kind].words, exam = newExamSettings(kind)
  return <div className="space-y-2 rounded-xl bg-muted p-4 text-sm"><p>Di aplikasi: <b>{participant}</b>, <b>{group}</b>, <b>{subject}</b>, <b>{teacher}</b>.</p>
    <p>Ujian baru: {exam.tries === 1 ? 'satu kali mengerjakan' : `boleh ${exam.tries} kali mengerjakan`}, {exam.release === 'submit' ? 'nilai dan pembahasan langsung muncul' : 'nilai diumumkan oleh kamu'}, {exam.lock ? `terkunci setelah ${exam.lock} pelanggaran` : 'pelanggaran hanya dicatat'}{defaultEntry(kind) === 'open' ? ', masuk lewat tautan' : ''}.</p></div>
}
