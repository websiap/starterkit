/** @jsxImportSource react */
// The member's own data: profile, WhatsApp number status, and the payout bank account (changing it asks for the
// password), and identity verification for withdrawing commission. Number verification comes in a later slice.
import { useState, type FormEvent, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Profile } from '@/features/donations/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { PasswordInput } from '@/ui/PasswordInput'
import { request } from '@/ui/shared'
import { VerificationCard } from './Verifikasi'

const KEY = ['/api/akun/profil']
/** 6281234567890 → 0812-3456-7890 for Indonesian numbers; others with a +. */
export const showNumber = (digits: string) => digits.startsWith('62')
  ? `0${digits.slice(2)}`.replace(/^(\d{4})(\d{4})(\d+)$/, '$1-$2-$3')
  : `+${digits}`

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
  return <Card>
    <CardHeader><CardTitle>Data diri</CardTitle><CardDescription>Nama dan sapaan dipakai di pesan dan kuitansi.</CardDescription></CardHeader>
    <CardContent>
      <form onSubmit={event => { const data = new FormData(event.currentTarget); void save.submit(event, Object.fromEntries(['name', 'salutation', 'email', 'bio', 'address'].map(key => [key, data.get(key)]))) }}>
        <fieldset disabled={save.busy} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
            <Field id="salutation" label="Sapaan"><Input id="salutation" name="salutation" defaultValue={profile?.salutation} maxLength={20} placeholder="Bapak/Ibu" /></Field>
            <Field id="name" label="Nama"><Input id="name" name="name" defaultValue={profile?.name} required maxLength={120} autoComplete="name" /></Field>
          </div>
          <Field id="email" label="Email (opsional)"><Input id="email" name="email" type="email" defaultValue={profile?.email} maxLength={254} autoComplete="email" /></Field>
          <Field id="address" label="Alamat"><Textarea id="address" name="address" defaultValue={profile?.address} maxLength={500} rows={2} autoComplete="street-address" /></Field>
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

export default function Akun() {
  const { data, error } = useQuery<{ profile: Profile | null }>({ queryKey: KEY })
  const profile = data?.profile ?? null
  return <div className="mx-auto max-w-3xl space-y-6">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Profil &amp; verifikasi</h1><p className="text-sm text-muted-foreground">Data Anda, rekening untuk pencairan, dan verifikasi identitas.</p></div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error ? <Skeleton className="h-64 w-full" /> : <>
      {profile?.whatsapp && <Card>
        <CardHeader><CardTitle>Nomor WhatsApp</CardTitle><CardDescription>Dipakai untuk masuk dan dihubungi CS.</CardDescription></CardHeader>
        <CardContent><div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <span className="font-medium tabular-nums">{showNumber(profile.whatsapp)}</span>
          {profile.whatsappVerified ? <Badge>Terverifikasi</Badge> : <Badge variant="outline">Belum terverifikasi</Badge>}
        </div></CardContent>
      </Card>}
      {!profile && data && <Alert role="status"><AlertDescription>Lengkapi data diri Anda untuk mulai.</AlertDescription></Alert>}
      <ProfileForm key={profile?.partyId ?? 'new'} profile={profile} />
      {profile && <BankForm profile={profile} />}
      <VerificationCard hasProfile={!!profile} />
    </>}
  </div>
}
