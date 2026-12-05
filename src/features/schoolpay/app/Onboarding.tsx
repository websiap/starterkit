/** @jsxImportSource react */
import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Check, ChevronLeft, ChevronRight, ClipboardPaste, Database, FlaskConical, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { RequestError, request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { RESET_WORD, type DemoSize, type SetupStatus } from '../contract'
import { SeedError, seedDemo, type Send } from '../seed'
import { schoolYearStart } from '../time'
import { Field } from './fields'
import { YearClasses } from './Masters'
import { loadMe, useMe } from './me'
import { RESET_URL, afterReset, refreshAll } from './ResetDialog'
import { StudentImport } from './Students'
import { YearTypes } from './Types'

// The onboarding wizard (SPEC 13.1): full screen over the app, for the bendahara. Each step saves through the API the
// pages use; where it stands is read from the data, so it can be left and picked up again.

export const ONBOARDING_URL = '/api/schoolpay/onboarding'

type Step = 'mulai' | 'profil' | 'tahun' | 'kelas' | 'jenis' | 'siswa' | 'tagihan'
const STEPS: { key: Exclude<Step, 'mulai'>; label: string }[] = [
  { key: 'profil', label: 'Profil sekolah' }, { key: 'tahun', label: 'Tahun ajaran' }, { key: 'kelas', label: 'Kelas' },
  { key: 'jenis', label: 'Jenis & tarif' }, { key: 'siswa', label: 'Siswa' }, { key: 'tagihan', label: 'Tagihan' },
]

const doneOf = (f: SetupStatus): Record<Exclude<Step, 'mulai'>, boolean> => ({
  profil: f.profile, tahun: f.year.id !== null, kelas: f.year.classes > 0, jenis: f.year.types > 0,
  siswa: f.year.students > 0, tagihan: f.year.students > 0 && f.year.uninvoiced === 0,
})

/** Where the wizard opens: the choice while there is no year, else the first step not done. */
function firstStep(f: SetupStatus): Step {
  if (f.year.id === null) return 'mulai'
  const done = doneOf(f)
  return STEPS.find(step => !done[step.key])?.key ?? 'tagihan'
}

/** The full-screen wizard. `onClose` is given when it was opened again from Beranda's card (onboarding already done). */
export function Onboarding({ onClose }: { onClose?: () => void }) {
  const facts = useQuery<SetupStatus>({ queryKey: [ONBOARDING_URL] })
  const [step, setStep] = useState<Step | null>(null)
  // Sample data stays on screen while it is made, whatever the facts say when they refetch (window focus, a reset).
  const [demoPicked, setDemoPicked] = useState(false)
  const f = facts.data
  const demo = demoPicked || f?.demo === 'running'
  useEffect(() => { if (f && step === null) setStep(firstStep(f)) }, [f, step])
  // Nothing behind the wizard scrolls while it is open.
  useEffect(() => { const old = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = old } }, [])

  const index = STEPS.findIndex(item => item.key === step)
  const go = (by: number) => setStep(STEPS[index + by]?.key ?? step)
  async function finish() {
    if (!onClose) await request(`${ONBOARDING_URL}/finish`, 'POST')
    await loadMe(true)
    onClose?.()
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="onboarding-title" className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background">
      <header className="sticky top-0 z-10 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-3">
          <p className="min-w-0 flex-1 truncate text-sm font-medium text-muted-foreground">Panduan awal</p>
          {f && f.year.id !== null && step !== 'mulai' && !demo && (
            <Button variant="ghost" size="sm" onClick={() => void finish()}><X />{onClose ? 'Tutup' : 'Keluar dari panduan'}</Button>
          )}
        </div>
        {step && step !== 'mulai' && f && !demo && <Progress current={index} done={doneOf(f)} onPick={key => setStep(key)} reachable={f.year.id !== null} />}
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 sm:py-10">
        {!f || !step ? <Skeleton className="h-64 w-full" /> : demo ? (
          <DemoStart retry={!demoPicked} onStart={() => setDemoPicked(true)} onBack={f.demo === 'running' ? undefined : () => setDemoPicked(false)}
            onRestart={() => { setDemoPicked(false); setStep('mulai') }} />
        ) : (
          <>
            {step === 'mulai' && <Start onReal={() => setStep('profil')} onDemo={() => setDemoPicked(true)} />}
            {step === 'profil' && <Profile onNext={() => go(1)} />}
            {step === 'tahun' && <Year facts={f} onBack={() => go(-1)} onNext={() => go(1)} />}
            {step === 'kelas' && f.year.id !== null && (
              <Section title={`Kelas ${f.year.name}`} lead="Buat semua kelas tahun ini sekaligus, misalnya 7A, 7B, 8A. Tingkat menentukan tarif per tingkat." done={f.year.classes > 0}
                onBack={() => go(-1)} onNext={() => go(1)}>
                <YearClasses year={{ id: f.year.id, name: f.year.name }} fromPreparation />
              </Section>
            )}
            {step === 'jenis' && f.year.id !== null && (
              <Section title={`Jenis pembayaran ${f.year.name}`} lead="Misalnya SPP (bulanan) dan Uang Gedung (sekali bayar). Tarif bisa dibedakan per tingkat." done={f.year.types > 0}
                onBack={() => go(-1)} onNext={() => go(1)}>
                <YearTypes yearId={f.year.id} yearName={f.year.name} withNew />
              </Section>
            )}
            {step === 'siswa' && f.year.id !== null && <Students facts={f} onBack={() => go(-1)} onNext={() => go(1)} />}
            {step === 'tagihan' && f.year.id !== null && <Invoices facts={f} onBack={() => go(-1)} onFinish={finish} />}
          </>
        )}
      </main>
    </div>
  )
}

function Progress({ current, done, onPick, reachable }: { current: number; done: Record<string, boolean>; onPick: (key: Exclude<Step, 'mulai'>) => void; reachable: boolean }) {
  return (
    <>
      <p className="mx-auto -mt-1 max-w-4xl px-4 pb-1 text-xs text-muted-foreground sm:hidden">Langkah {current + 1} dari {STEPS.length}: <span className="font-medium text-foreground">{STEPS[current]?.label}</span></p>
      <ol className="mx-auto flex max-w-4xl gap-1 overflow-x-auto px-4 pb-3" aria-label="Langkah">
        {STEPS.map((step, i) => (
          <li key={step.key} className="min-w-0 flex-1">
            <button type="button" disabled={!reachable && i > 0} onClick={() => onPick(step.key)} aria-current={i === current ? 'step' : undefined}
              className="group w-full text-left sm:min-w-16 focus-visible:outline-none disabled:cursor-default">
              <span className={cn('block h-1.5 rounded-full', i === current ? 'bg-primary' : done[step.key] ? 'bg-primary/40' : 'bg-muted')} />
              <span className={cn('sr-only mt-1 items-center gap-1 truncate text-xs group-focus-visible:underline sm:not-sr-only sm:flex', i === current ? 'font-medium text-foreground' : 'text-muted-foreground')}>
                {done[step.key] && <Check className="size-3 shrink-0" aria-hidden />}<span className="truncate">{step.label}</span>{done[step.key] && <span className="sr-only"> (selesai)</span>}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </>
  )
}

/**
 * A step's frame: title, what it is for, its content, and the buttons. `next` saves before moving on (else the step saved
 * as it went, and Lanjut needs it `done`); a step not done and not `required` can be skipped.
 */
function Section({ title, lead, done, children, onBack, onNext, next, nextLabel = 'Lanjut', busy = false, required = false }: {
  title: string; lead: ReactNode; done: boolean; children: ReactNode; onBack?: () => void; onNext: () => void
  next?: () => Promise<void>; nextLabel?: string; busy?: boolean; required?: boolean
}) {
  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <h1 id="onboarding-title" className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="max-w-prose text-muted-foreground">{lead}</p>
      </div>
      {children}
      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        {onBack && <Button variant="ghost" onClick={onBack}><ChevronLeft />Kembali</Button>}
        <span className="flex-1" />
        {!done && !required && <Button variant="outline" onClick={onNext}>Lewati, isi nanti</Button>}
        <Button className="ml-auto" disabled={busy || !(done || next)} onClick={() => (next ? void next() : onNext())}>
          {busy && <Loader2 className="animate-spin" />}{nextLabel}<ChevronRight />
        </Button>
      </div>
    </section>
  )
}

function Start({ onReal, onDemo }: { onReal: () => void; onDemo: () => void }) {
  const card = 'flex flex-col gap-3 rounded-xl border p-5 text-left transition-colors hover:border-primary hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <h1 id="onboarding-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">Selamat datang! Mari siapkan sekolah Anda.</h1>
        <p className="max-w-prose text-muted-foreground">Mau mulai dari mana? Keduanya bisa diubah nanti: data contoh bisa dihapus kapan saja, lalu Anda mulai dengan data asli.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <button type="button" className={card} onClick={onReal}>
          <Database className="size-6 text-primary" aria-hidden />
          <span className="text-lg font-semibold">Mulai dengan data asli</span>
          <span className="text-sm text-muted-foreground">Isi profil sekolah, tahun ajaran, kelas, tarif, dan siswa, langkah demi langkah. Setiap langkah langsung tersimpan; bisa dilewati dan dilanjutkan nanti.</span>
          <span className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-primary">Mulai<ChevronRight className="size-4" /></span>
        </button>
        <button type="button" className={card} onClick={onDemo}>
          <FlaskConical className="size-6 text-amber-600" aria-hidden />
          <span className="text-lg font-semibold">Coba dulu dengan data contoh</span>
          <span className="text-sm text-muted-foreground">Sekolah fiktif lengkap dengan siswa, tagihan, pembayaran, dan tabungan, untuk mencoba semua fitur tanpa takut salah. Setelah puas, hapus dengan Reset dan mulai dengan data asli.</span>
          <span className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-primary">Pilih ukuran<ChevronRight className="size-4" /></span>
        </button>
      </div>
    </section>
  )
}

/** A `Send` for the seed over the browser's own session; plain fetch, so the app does not refetch after every write. */
const browserSend: Send = async (method, path, body, allow = []) => {
  const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await response.text()
  const data = text ? JSON.parse(text) : null
  if (!response.ok && !allow.includes(response.status)) throw new SeedError(data?.error ?? `Permintaan gagal (${response.status}).`)
  return { ...data, __status: response.status }
}

const SIZES: { key: DemoSize; title: string; detail: string }[] = [
  { key: 'kecil', title: 'Kecil · sekitar 1 menit', detail: 'Dua tahun ajaran (kelas 7 dan 8), sekitar 110 siswa. Cukup untuk mencoba kasir, tunggakan, kenaikan kelas, dan laporan.' },
  { key: 'besar', title: 'Besar · 3–5 menit', detail: 'Lima tahun ajaran, sekitar 430 siswa dengan lulusan, beasiswa, dan tabungan bertahun-tahun.' },
]

/**
 * Sample data: size, the bendahara's password (the demo cashier and guardian get it, and must change it), then the seed
 * in this tab with a progress bar. `retry`: a seed that stopped earlier; its data is reset first.
 */
function DemoStart({ retry, onStart, onBack, onRestart }: { retry: boolean; onStart: () => void; onBack?: () => void; onRestart: () => void }) {
  const navigate = useNavigate()
  const [size, setSize] = useState<DemoSize>('kecil')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [run, setRun] = useState<{ fraction: number; line: string } | null>(null)
  const [started, setStarted] = useState(retry)

  async function start() {
    setError('')
    setRun({ fraction: 0, line: 'Memeriksa kata sandi…' })
    try {
      onStart()
      if (started) await browserSend('POST', RESET_URL, { password, confirm: RESET_WORD })
      await browserSend('POST', `${ONBOARDING_URL}/demo`, { password, size })
      setStarted(true)
      await seedDemo(browserSend, password, line => setRun(old => ({ fraction: old?.fraction ?? 0, line })), { size, profile: false, progress: fraction => setRun(old => ({ line: old?.line ?? '', fraction })) })
      await browserSend('POST', `${ONBOARDING_URL}/demo-done`)
      await refreshAll()
      toast.success('Data contoh siap. Selamat mencoba!')
      navigate('/app')
    } catch (failure) {
      setRun(null)
      setError(failure instanceof SeedError || failure instanceof RequestError || failure instanceof Error ? failure.message : 'Gagal membuat data contoh.')
    }
  }

  if (run) return (
    <section className="mx-auto max-w-xl space-y-5 py-10 text-center" aria-live="polite">
      <Loader2 className="mx-auto size-8 animate-spin text-primary" aria-hidden />
      <h1 id="onboarding-title" className="text-2xl font-semibold tracking-tight">Membuat data contoh…</h1>
      <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(run.fraction * 100)}>
        <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.max(3, run.fraction * 100)}%` }} />
      </div>
      <p className="text-sm text-muted-foreground">{run.line}</p>
      <p className="text-sm font-medium">Jangan tutup atau muat ulang tab ini sampai selesai.</p>
    </section>
  )

  return (
    <section className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-2">
        <h1 id="onboarding-title" className="text-2xl font-semibold tracking-tight">{retry ? 'Data contoh belum lengkap' : 'Coba dengan data contoh'}</h1>
        <p className="text-muted-foreground">{retry
          ? 'Pembuatan data contoh sebelumnya terhenti. Hapus lalu buat lagi, atau hapus dan mulai dengan data asli.'
          : 'Semua nama dan angka fiktif. Kuitansi dan laporan tercetak dengan cap CONTOH. Saat sudah siap memakai data asli, tekan Reset: semua data contoh terhapus dan panduan ini mulai lagi.'}</p>
      </div>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">Ukuran data contoh</legend>
        {SIZES.map(item => (
          <label key={item.key} className={cn('flex cursor-pointer flex-col gap-1 rounded-lg border p-4 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring', size === item.key && 'border-primary bg-accent/50')}>
            <input type="radio" name="demo-size" className="sr-only" checked={size === item.key} onChange={() => setSize(item.key)} />
            <span className="flex items-center gap-2 font-medium">{size === item.key && <Check className="size-4 text-primary" aria-hidden />}{item.title}</span>
            <span className="text-sm text-muted-foreground">{item.detail}</span>
          </label>
        ))}
      </fieldset>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void start() }}>
        <Field label="Kata sandi Anda" htmlFor="demo-password" hint="Untuk memastikan ini Anda. Akun contoh kasir1 dan wali 0812 0000 0001 memakai kata sandi yang sama dan wajib menggantinya saat pertama masuk.">
          <Input id="demo-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />
        </Field>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <div className="flex flex-wrap items-center gap-2 border-t pt-4">
          {onBack && <Button type="button" variant="ghost" onClick={onBack}><ChevronLeft />Kembali</Button>}
          {retry && <Button type="button" variant="outline" disabled={!password} onClick={() => void (async () => {
            try { await browserSend('POST', RESET_URL, { password, confirm: RESET_WORD }); await afterReset(navigate); onRestart() } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal menghapus.') }
          })()}>Hapus, mulai dengan data asli</Button>}
          <span className="flex-1" />
          <Button type="submit" className="ml-auto" disabled={!password}>{retry || started ? 'Hapus dan buat lagi' : 'Buat data contoh'}<ChevronRight /></Button>
        </div>
      </form>
    </section>
  )
}

function Profile({ onNext }: { onNext: () => void }) {
  const { me } = useMe()
  const defaultName = me?.school.schoolName === 'Nama Sekolah'
  const [name, setName] = useState(defaultName ? '' : me?.school.schoolName ?? '')
  const [address, setAddress] = useState(me?.school.schoolAddress ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    setBusy(true); setError('')
    try {
      await request('/api/admin/settings/schoolpay', 'PUT', { changes: { 'schoolpay.schoolName': name.trim(), 'schoolpay.schoolAddress': address.trim() } })
      await loadMe(true)
      onNext()
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal menyimpan.') } finally { setBusy(false) }
  }
  return (
    <Section title="Profil sekolah" lead="Nama dan alamat ini tercetak di kepala kuitansi dan laporan. Bisa diubah nanti di Pengaturan." done={name.trim().length > 0}
      onNext={onNext} next={save} busy={busy || !name.trim()} required nextLabel="Simpan dan lanjut">
      <div className="grid max-w-xl gap-4">
        <Field label="Nama sekolah" htmlFor="school-name"><Input id="school-name" value={name} maxLength={100} onChange={e => setName(e.target.value)} placeholder="Misalnya SMP Harapan Bangsa" required /></Field>
        <Field label="Alamat" htmlFor="school-address" hint="Opsional."><Textarea id="school-address" value={address} maxLength={300} rows={3} onChange={e => setAddress(e.target.value)} /></Field>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      </div>
    </Section>
  )
}

function Year({ facts, onBack, onNext }: { facts: SetupStatus; onBack: () => void; onNext: () => void }) {
  const { me } = useMe()
  const suggested = schoolYearStart(me?.today ?? new Date().toISOString().slice(0, 10))
  const [start, setStart] = useState(suggested)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (facts.year.id !== null) return (
    <Section title="Tahun ajaran" lead="Tahun ajaran berjalan Juli sampai Juni. Tahun berikutnya disiapkan nanti lewat Persiapan tahun ajaran." done onBack={onBack} onNext={onNext}>
      <p className="flex items-center gap-2 rounded-lg border p-4"><Check className="size-5 text-emerald-600" aria-hidden />Tahun ajaran aktif: <span className="font-medium">{facts.year.name}</span></p>
    </Section>
  )
  async function save() {
    setBusy(true); setError('')
    try { await request('/api/schoolpay/years', 'POST', { startYear: start }); onNext() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal menyimpan.') } finally { setBusy(false) }
  }
  return (
    <Section title="Tahun ajaran" lead="Pilih tahun ajaran yang sedang berjalan. Tahun ajaran berjalan Juli sampai Juni, dan yang pertama langsung aktif." done={false}
      onBack={onBack} onNext={onNext} next={save} busy={busy} required nextLabel="Buat dan lanjut">
      <fieldset className="grid max-w-xl gap-2 sm:grid-cols-3">
        <legend className="sr-only">Tahun ajaran</legend>
        {[suggested - 1, suggested, suggested + 1].map(year => (
          <label key={year} className={cn('cursor-pointer rounded-lg border p-3 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring', start === year && 'border-primary bg-accent/50')}>
            <input type="radio" name="year" className="sr-only" checked={start === year} onChange={() => setStart(year)} />
            <span className="block font-medium">{year}/{year + 1}</span>
            <span className="block text-xs text-muted-foreground">Juli {year} – Juni {year + 1}{year === suggested ? ' · berjalan' : ''}</span>
          </label>
        ))}
      </fieldset>
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    </Section>
  )
}

function Students({ facts, onBack, onNext }: { facts: SetupStatus; onBack: () => void; onNext: () => void }) {
  const [importing, setImporting] = useState(false)
  return (
    <Section title={`Siswa ${facts.year.name}`} lead="Tempel daftar siswa dari Excel atau Google Sheets, lengkap dengan kelasnya. Siswa juga bisa ditambah satu per satu nanti di halaman Siswa." done={facts.year.students > 0}
      onBack={onBack} onNext={onNext}>
      <div className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center">
        <p className="flex-1">{facts.year.students > 0 ? <><span className="font-medium">{facts.year.students} siswa</span> sudah masuk ke kelas {facts.year.name}.</> : 'Belum ada siswa.'}</p>
        <Button variant={facts.year.students > 0 ? 'outline' : 'default'} disabled={facts.year.classes === 0} onClick={() => setImporting(true)}><ClipboardPaste />Tempel dari spreadsheet</Button>
      </div>
      {facts.year.classes === 0 && <p className="text-sm text-muted-foreground">Buat kelas dulu: setiap siswa masuk ke salah satu kelas.</p>}
      <StudentImport open={importing} onOpenChange={setImporting} yearId={facts.year.id!} yearName={facts.year.name} />
    </Section>
  )
}

function Invoices({ facts, onBack, onFinish }: { facts: SetupStatus; onBack: () => void; onFinish: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { students, uninvoiced, types } = facts.year
  async function generate() {
    setBusy(true); setError('')
    try { const r = await request<{ create: number }>(`/api/schoolpay/invoices/generate/year?tahun=${facts.year.id}`, 'POST'); toast.success(`${r.create} tagihan dibuat.`) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal membuat tagihan.') } finally { setBusy(false) }
  }
  return (
    <Section title="Tagihan siswa" lead="Tagihan dibuat dari jenis pembayaran untuk semua siswa sekaligus: satu baris per bulan untuk SPP, satu baris untuk pembayaran sekali bayar." done
      onBack={onBack} onNext={() => void onFinish()} next={onFinish} nextLabel="Selesai">
      <div className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center">
        <p className="flex-1">
          {students === 0 || types === 0 ? 'Tagihan bisa dibuat setelah ada siswa dan jenis pembayaran. Lewati dulu; kartu di Beranda mengingatkan langkah yang tersisa.'
            : uninvoiced > 0 ? <><span className="font-medium">{uninvoiced} siswa</span> belum ditagih.</>
            : <span className="inline-flex items-center gap-2"><Check className="size-5 text-emerald-600" aria-hidden />Semua siswa sudah ditagih.</span>}
        </p>
        {students > 0 && types > 0 && uninvoiced > 0 && <Button disabled={busy} onClick={() => void generate()}>{busy && <Loader2 className="animate-spin" />}Buat tagihan</Button>}
      </div>
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
      <p className="text-sm text-muted-foreground">Setelah selesai, Beranda menampilkan sisa langkahnya: mencatat pembayaran pertama di Kasir, rekening transfer, dan akun kasir.</p>
    </Section>
  )
}
