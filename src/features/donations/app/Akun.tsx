/** @jsxImportSource react */
// The member's own data: profile, WhatsApp number status (reverse verification and number change), and the payout
// bank account (changing it asks for the password), and identity verification for withdrawing commission.
import { useState, type FormEvent, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { UserRound } from 'lucide-react'
import type { Profile, Region } from '@/features/donations/contract'
import { showNumber } from '@/features/donations/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { PasswordInput } from '@/ui/PasswordInput'
import { request } from '@/ui/shared'
import { NumberCard } from './NomorCard'
import { emptyRegion, RegionFields } from './RegionFields'
import { VerificationCard } from './Verifikasi'

const KEY = ['/api/akun/profil']

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return <div className="space-y-2"><Label htmlFor={id}>{label}</Label>{children}{hint && <p id={`${id}-help`} className="text-xs text-muted-foreground">{hint}</p>}</div>
}

/** A form that sends its fields, shows the server's error next to them, and refreshes the profile. */
function useSave(path: string, done: string) {
  const client = useQueryClient()
  const [state, setState] = useState<{ busy: boolean; error: string; ok: string }>({ busy: false, error: '', ok: '' })
  async function submit(event: FormEvent<HTMLFormElement>, body: Record<string, unknown>, after?: () => void) {
    event.preventDefault()
    setState({ busy: true, error: '', ok: '' })
    try {
      const { profile } = await request<{ profile: Profile }>(path, 'PUT', body)
      client.setQueryData(KEY, { profile })
      setState({ busy: false, error: '', ok: done })
      after?.()
    } catch (error) { setState({ busy: false, error: error instanceof Error ? error.message : 'Gagal menyimpan.', ok: '' }) }
  }
  return { ...state, submit }
}

function ProfileForm({ profile }: { profile: Profile | null }) {
  const save = useSave('/api/akun/profil', 'Profil tersimpan.')
  const [region, setRegion] = useState<Region>(profile?.region ?? emptyRegion)
  return <Card>
    <CardHeader><CardTitle>Data diri</CardTitle><CardDescription>Nama dan sapaan dipakai di pesan dan kuitansi.</CardDescription></CardHeader>
    <CardContent>
      <form onSubmit={event => { const data = new FormData(event.currentTarget); void save.submit(event, { ...Object.fromEntries(['name', 'salutation', 'email', 'bio', 'address'].map(key => [key, data.get(key)])), region }) }}>
        <fieldset disabled={save.busy} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
            <Field id="salutation" label="Sapaan"><Input id="salutation" name="salutation" defaultValue={profile?.salutation} maxLength={20} placeholder="Bapak/Ibu" /></Field>
            <Field id="name" label="Nama"><Input id="name" name="name" defaultValue={profile?.name} required maxLength={120} autoComplete="name" /></Field>
          </div>
          <Field id="email" label="Email (opsional)"><Input id="email" name="email" type="email" defaultValue={profile?.email} maxLength={254} autoComplete="email" /></Field>
          <RegionFields region={region} onChange={setRegion} />
          <Field id="address" label="Alamat" hint="Tulis lanjutannya (nama jalan, nomor, RT/RW) di sini."><Textarea id="address" name="address" defaultValue={profile?.address} maxLength={500} rows={2} autoComplete="street-address" /></Field>
          <Field id="bio" label="Tentang saya"><Textarea id="bio" name="bio" defaultValue={profile?.bio} maxLength={1000} rows={3} /></Field>
          {save.error && <Alert variant="destructive" role="alert"><AlertDescription>{save.error}</AlertDescription></Alert>}
          {save.ok && <Alert role="status"><AlertDescription>{save.ok}</AlertDescription></Alert>}
          <div><Button type="submit">{save.busy ? 'Menyimpan…' : 'Simpan profil'}</Button></div>
        </fieldset>
      </form>
    </CardContent>
  </Card>
}

function BankForm({ profile }: { profile: Profile }) {
  const save = useSave('/api/akun/rekening', 'Rekening tersimpan.')
  const [key, setKey] = useState(0)
  return <Card>
    <CardHeader><CardTitle>Rekening pencairan</CardTitle><CardDescription>Untuk mencairkan komisi penggalangan. Mengubahnya meminta kata sandi Anda lagi.</CardDescription></CardHeader>
    <CardContent>
      <form key={key} onSubmit={event => { const data = new FormData(event.currentTarget); void save.submit(event, Object.fromEntries(['name', 'account', 'holder', 'password'].map(name => [name, data.get(name)])), () => setKey(k => k + 1)) }}>
        <fieldset disabled={save.busy} className="grid gap-4">
          <Field id="bank-name" label="Bank"><Input id="bank-name" name="name" defaultValue={profile.bank?.name} required maxLength={60} placeholder="BCA, BSI, Mandiri…" /></Field>
          <Field id="bank-account" label="Nomor rekening"><Input id="bank-account" name="account" defaultValue={profile.bank?.account} required maxLength={40} inputMode="numeric" /></Field>
          <Field id="bank-holder" label="Atas nama"><Input id="bank-holder" name="holder" defaultValue={profile.bank?.holder} required maxLength={120} /></Field>
          <Field id="bank-password" label="Kata sandi Anda"><PasswordInput id="bank-password" name="password" required maxLength={128} autoComplete="current-password" /></Field>
          {save.error && <Alert variant="destructive" role="alert"><AlertDescription>{save.error}</AlertDescription></Alert>}
          {save.ok && <Alert role="status"><AlertDescription>{save.ok}</AlertDescription></Alert>}
          <div><Button type="submit">{save.busy ? 'Menyimpan…' : 'Simpan rekening'}</Button></div>
        </fieldset>
      </form>
    </CardContent>
  </Card>
}

/** The member's profile photo (the asset store's first member-facing use): a public image of at most 5 MB, replaced
 *  through a file picker. The upload stages the image and attaches it; the previous photo is claimed for cleanup. */
function PhotoCard({ profile }: { profile: Profile }) {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function replace(file: File) {
    setBusy(true); setError('')
    try {
      const form = new FormData()
      form.set('file', file)
      const response = await fetch('/api/akun/foto', { method: 'POST', body: form })
      const body = await response.json().catch(() => ({})) as { error?: string }
      if (!response.ok) throw new Error(body.error ?? 'Gagal mengunggah.')
      client.invalidateQueries({ queryKey: KEY })
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Gagal mengunggah.') }
    setBusy(false)
  }
  return <Card>
    <CardHeader><CardTitle>Foto profil</CardTitle><CardDescription>Tampil di halaman kampanye Anda sebagai penggalang.</CardDescription></CardHeader>
    <CardContent className="space-y-3">
      <div className="flex items-center gap-4">
        {profile.photo
          ? <img src={profile.photo} alt="Foto profil" className="size-16 rounded-full border object-cover" />
          : <div className="flex size-16 items-center justify-center rounded-full border bg-muted text-muted-foreground"><UserRound /></div>}
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm shadow-xs">
          {busy ? 'Mengunggah…' : 'Ganti foto'}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy}
            onChange={event => { const file = event.target.files?.[0]; if (file) void replace(file); event.target.value = '' }} />
        </label>
      </div>
      {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    </CardContent>
  </Card>
}

export default function Akun() {
  const { data, error } = useQuery<{ profile: Profile | null }>({ queryKey: KEY })
  const profile = data?.profile ?? null
  return <div className="mx-auto max-w-3xl space-y-6">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Profil &amp; verifikasi</h1><p className="text-sm text-muted-foreground">Data Anda, rekening untuk pencairan, dan verifikasi identitas.</p></div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error ? <Skeleton className="h-64 w-full" /> : <>
      {profile?.whatsapp && <NumberCard whatsapp={profile.whatsapp} verified={profile.whatsappVerified} />}
      {!profile && data && <Alert role="status"><AlertDescription>Lengkapi data diri Anda untuk mulai.</AlertDescription></Alert>}
      <ProfileForm key={profile?.partyId ?? 'new'} profile={profile} />
      {profile && <PhotoCard profile={profile} />}
      {profile && <BankForm profile={profile} />}
      <VerificationCard hasProfile={!!profile} />
    </>}
  </div>
}
