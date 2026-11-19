/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Check, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { RequestError, request } from '@/ui/shared'
import { updatePublicSettings, useSiteTitle } from '@/ui/site'
import { cn } from '@/ui/utils'
import { accountType } from '../account-types'
import { MONTHS, TIMEZONES, type BooksState, type SetupInput } from '../contract'
import { TEMPLATES, templateAccounts, type TemplateKey } from '../templates'

type Profile = { name: string; npwp: string; address: string; phone: string }
type Errors = Partial<Record<keyof Profile | keyof SetupInput, string>>

const STEPS = ['Usaha', 'Mata uang & periode', 'Daftar akun', 'Ringkasan'] as const

/** First day of the month of `today` (YYYY-MM-DD). */
const monthStart = (today: string) => `${today.slice(0, 7)}-01`

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return <div className="space-y-1.5">
    <Label htmlFor={id}>{label}</Label>
    {children}
    {error ? <p className="text-xs text-destructive">{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
  </div>
}

/** The one-time setup of the books (admin only): business profile, base currency, period, chart of accounts. */
export function SetupWizard({ state }: { state: BooksState }) {
  const queryClient = useQueryClient()
  const title = useSiteTitle()
  const [step, setStep] = useState(0)
  const [profile, setProfile] = useState<Profile>({ name: title === 'Akuntansi' ? '' : title, npwp: '', address: '', phone: '' })
  const [setup, setSetup] = useState<SetupInput>({ baseCurrency: 'IDR', booksStartDate: monthStart(state.today), fiscalStartMonth: 1, timezone: 'Asia/Jakarta', template: 'jasa' })
  const [errors, setErrors] = useState<Errors>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const currency = state.currencies.find((item) => item.code === setup.baseCurrency)

  function check(at: number): Errors {
    const found: Errors = {}
    if (at === 0 && !profile.name.trim()) found.name = 'Isi nama usaha.'
    if (at === 0 && profile.npwp && ![15, 16].includes(profile.npwp.replace(/\D/g, '').length)) found.npwp = 'NPWP harus 15 atau 16 digit.'
    if (at === 1 && !setup.booksStartDate) found.booksStartDate = 'Isi tanggal mulai pembukuan.'
    return found
  }

  function next() {
    const found = check(step)
    setErrors(found)
    if (!Object.keys(found).length) setStep(step + 1)
  }

  async function finish() {
    setBusy(true); setError(null)
    try {
      await request('/api/admin/settings/site', 'PUT', { changes: { 'site.title': profile.name.trim() } })
      updatePublicSettings({ 'site.title': profile.name.trim() })
      await request('/api/admin/settings/business', 'PUT', { changes: { 'business.npwp': profile.npwp.trim(), 'business.address': profile.address.trim(), 'business.phone': profile.phone.trim() } })
      await request('/api/admin/ledger/setup', 'POST', setup)
      await queryClient.invalidateQueries()
      toast.success('Pembukuan siap dipakai.')
    } catch (problem) {
      if (problem instanceof RequestError) {
        const data = problem.data as { errors?: Record<string, string>; field?: keyof SetupInput }
        if (data.errors) {
          setErrors({ name: data.errors['site.title'], npwp: data.errors['business.npwp'], address: data.errors['business.address'], phone: data.errors['business.phone'] })
          setStep(0)
        } else if (data.field) {
          setErrors({ [data.field]: problem.message })
          setStep(data.field === 'template' ? 2 : 1)
        }
      }
      setError(problem instanceof Error ? problem.message : 'Gagal menyiapkan pembukuan.')
    } finally { setBusy(false) }
  }

  const accounts = templateAccounts(setup.template)

  return <div className="mx-auto max-w-2xl space-y-6">
    <div className="space-y-1">
      <p className="text-xs font-semibold tracking-[0.2em] text-primary">PENYIAPAN</p>
      <h1 className="text-2xl font-semibold tracking-tight">Siapkan pembukuan</h1>
      <p className="text-sm text-muted-foreground">Empat langkah singkat. Setelah ini Anda bisa mencatat saldo awal dan transaksi.</p>
    </div>

    <ol className="grid grid-cols-4 gap-2" aria-label="Langkah">
      {STEPS.map((label, index) => <li key={label} aria-current={index === step ? 'step' : undefined} className="space-y-1.5">
        <div className={cn('h-1 rounded-full bg-muted', index <= step && 'bg-primary')} />
        <p className={cn('hidden text-xs sm:block', index === step ? 'font-medium text-foreground' : 'text-muted-foreground')}>{index + 1}. {label}</p>
      </li>)}
    </ol>

    <Card>
      <CardHeader>
        <CardTitle>{STEPS[step]}</CardTitle>
        <CardDescription>{[
          'Nama dan identitas usaha untuk dokumen cetak. Bisa diubah nanti di Pengaturan.',
          'Mata uang dasar dipakai di semua laporan dan tidak bisa diubah setelah ada transaksi.',
          'Pilih daftar akun awal yang paling dekat dengan usaha Anda. Akun bisa ditambah, diubah, atau dinonaktifkan nanti.',
          'Periksa sekali lagi sebelum memulai.',
        ][step]}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error}</AlertDescription></Alert>}

        {step === 0 && <>
          <Field id="setup-name" label="Nama usaha" error={errors.name}>
            <Input id="setup-name" autoFocus value={profile.name} maxLength={80} aria-invalid={!!errors.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="setup-npwp" label="NPWP (opsional)" error={errors.npwp}>
              <Input id="setup-npwp" inputMode="numeric" value={profile.npwp} aria-invalid={!!errors.npwp} onChange={(event) => setProfile({ ...profile, npwp: event.target.value })} />
            </Field>
            <Field id="setup-phone" label="Telepon (opsional)" error={errors.phone}>
              <Input id="setup-phone" inputMode="tel" value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} />
            </Field>
          </div>
          <Field id="setup-address" label="Alamat (opsional)" error={errors.address}>
            <Textarea id="setup-address" rows={3} value={profile.address} onChange={(event) => setProfile({ ...profile, address: event.target.value })} />
          </Field>
        </>}

        {step === 1 && <div className="grid gap-4 sm:grid-cols-2">
          <Field id="setup-currency" label="Mata uang dasar" error={errors.baseCurrency} hint={currency ? `${currency.precision} angka desimal` : undefined}>
            <Select value={setup.baseCurrency} onValueChange={(baseCurrency) => setSetup({ ...setup, baseCurrency })}>
              <SelectTrigger id="setup-currency" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{state.currencies.map((item) => <SelectItem key={item.code} value={item.code}>{item.code} · {item.name}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="setup-timezone" label="Zona waktu" error={errors.timezone} hint="Menentukan tanggal hari ini untuk transaksi.">
            <Select value={setup.timezone} onValueChange={(timezone) => setSetup({ ...setup, timezone })}>
              <SelectTrigger id="setup-timezone" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{TIMEZONES.map((zone) => <SelectItem key={zone.id} value={zone.id}>{zone.label}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="setup-fiscal" label="Awal tahun buku" error={errors.fiscalStartMonth} hint="Umumnya Januari.">
            <Select value={String(setup.fiscalStartMonth)} onValueChange={(value) => setSetup({ ...setup, fiscalStartMonth: Number(value) })}>
              <SelectTrigger id="setup-fiscal" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{MONTHS.map((month, index) => <SelectItem key={month} value={String(index + 1)}>{month}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="setup-start" label="Mulai pembukuan" error={errors.booksStartDate} hint="Saldo awal dicatat per tanggal ini; transaksi sebelumnya tidak bisa dicatat.">
            <Input id="setup-start" type="date" value={setup.booksStartDate} aria-invalid={!!errors.booksStartDate} onChange={(event) => setSetup({ ...setup, booksStartDate: event.target.value })} />
          </Field>
        </div>}

        {step === 2 && <div className="space-y-4">
          <div role="radiogroup" aria-label="Daftar akun awal" className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(TEMPLATES) as TemplateKey[]).map((key) => <button key={key} type="button" role="radio" aria-checked={setup.template === key}
              onClick={() => setSetup({ ...setup, template: key })}
              className={cn('rounded-lg border p-4 text-left transition-colors hover:bg-muted/50', setup.template === key && 'border-primary ring-1 ring-primary')}>
              <div className="flex items-center justify-between gap-2"><span className="font-medium">{TEMPLATES[key].label}</span>{setup.template === key && <Check className="size-4 text-primary" />}</div>
              <p className="mt-1 text-sm text-muted-foreground">{TEMPLATES[key].description}</p>
              <p className="mt-2 text-xs text-muted-foreground">{templateAccounts(key).length} akun</p>
            </button>)}
          </div>
          <details className="rounded-lg border">
            <summary className="cursor-pointer px-4 py-2 text-sm font-medium">Lihat {accounts.length} akun</summary>
            <ul className="max-h-72 divide-y overflow-y-auto border-t text-sm">
              {accounts.map((account) => <li key={account.code} className="flex items-center gap-3 px-4 py-1.5">
                <span className="w-16 shrink-0 text-muted-foreground tabular-nums">{account.code}</span>
                <span className="min-w-0 flex-1 truncate">{account.name}</span>
                <span className="hidden text-xs text-muted-foreground sm:inline">{accountType(account.type)?.label}</span>
              </li>)}
            </ul>
          </details>
        </div>}

        {step === 3 && <dl className="divide-y rounded-lg border text-sm">
          {[
            ['Nama usaha', profile.name],
            ['Mata uang dasar', `${setup.baseCurrency} · ${currency?.name ?? ''}`],
            ['Zona waktu', TIMEZONES.find((zone) => zone.id === setup.timezone)?.label],
            ['Awal tahun buku', MONTHS[setup.fiscalStartMonth - 1]],
            ['Mulai pembukuan', new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${setup.booksStartDate}T00:00:00Z`))],
            ['Daftar akun', `${TEMPLATES[setup.template].label} (${accounts.length} akun)`],
          ].map(([label, value]) => <div key={label} className="flex justify-between gap-4 px-4 py-2.5"><dt className="text-muted-foreground">{label}</dt><dd className="text-right font-medium">{value}</dd></div>)}
        </dl>}
      </CardContent>
      <CardFooter className="justify-between border-t">
        <Button type="button" variant="ghost" disabled={step === 0 || busy} onClick={() => setStep(step - 1)}><ChevronLeft />Kembali</Button>
        {step < STEPS.length - 1
          ? <Button type="button" onClick={next}>Lanjut<ChevronRight /></Button>
          : <Button type="button" disabled={busy} onClick={finish}>{busy ? <Loader2 className="animate-spin" /> : <Check />}Mulai pembukuan</Button>}
      </CardFooter>
    </Card>
  </div>
}
