/** @jsxImportSource react */
// The member's identity verification: needed before a fundraiser can withdraw commission. Name on the ID, a photo of
// the ID and a selfie with it; then "Ajukan". Documents are private and only the reviewing administrator opens them.
import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Upload } from 'lucide-react'
import { VERIFICATION_FIELDS, VERIFICATION_SLOTS, type MyVerification, type VerificationStatus } from '@/features/donations/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { queryClient, request } from '@/ui/shared'

export const STATUS: Record<VerificationStatus, { label: string; variant: 'default' | 'secondary' | 'outline' | 'destructive' }> = {
  draft: { label: 'Belum diajukan', variant: 'outline' },
  review: { label: 'Sedang ditinjau', variant: 'secondary' },
  verified: { label: 'Terverifikasi', variant: 'default' },
  rejected: { label: 'Ditolak', variant: 'destructive' },
  banned: { label: 'Diblokir', variant: 'destructive' },
}
const KEY = ['/api/akun/verifikasi']

/** Sends one photo as multipart/form-data (the JSON `request` helper does not carry files). */
async function uploadPhoto(slot: string, file: File) {
  const form = new FormData()
  form.set('slot', slot)
  form.set('file', file)
  const response = await fetch('/api/akun/verifikasi/dokumen', { method: 'POST', body: form })
  const body = await response.json().catch(() => ({})) as { error?: string }
  if (!response.ok) throw new Error(body.error ?? 'Gagal mengunggah.')
  void queryClient.invalidateQueries()
}

export function VerificationCard({ hasProfile }: { hasProfile: boolean }) {
  const { data } = useQuery<{ verification: MyVerification }>({ queryKey: KEY })
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const verification = data?.verification
  if (!verification) return null
  const editable = verification.status === 'draft' || verification.status === 'rejected'

  async function run(label: string, work: () => Promise<unknown>) {
    setBusy(label); setError('')
    try { await work() } catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal.') } finally { setBusy('') }
  }
  const saveFields = () => request('/api/akun/verifikasi', 'PUT', Object.fromEntries(VERIFICATION_FIELDS.map(({ field }) => [field, new FormData(form.current!).get(field)])))

  return <Card>
    <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
      <div className="space-y-1.5"><CardTitle>Verifikasi identitas</CardTitle><CardDescription>Dibutuhkan untuk mencairkan komisi penggalangan. Dokumen hanya dilihat admin.</CardDescription></div>
      <Badge variant={STATUS[verification.status].variant}>{STATUS[verification.status].label}</Badge>
    </CardHeader>
    <CardContent>
      {!hasProfile ? <p className="text-sm text-muted-foreground">Simpan data diri terlebih dahulu.</p>
        : <form ref={form} onSubmit={event => { event.preventDefault(); void run('submit', async () => { await saveFields(); await request('/api/akun/verifikasi/ajukan', 'POST') }) }}>
          <fieldset disabled={!editable || !!busy} className="grid gap-4">
            {verification.reason && <Alert variant={verification.status === 'draft' ? 'default' : 'destructive'} role="status"><AlertDescription>Catatan admin: {verification.reason}</AlertDescription></Alert>}
            {VERIFICATION_FIELDS.map(({ field, label, max }) => <div key={field} className="space-y-2">
              <Label htmlFor={`v-${field}`}>{label}</Label>
              <Input id={`v-${field}`} name={field} defaultValue={verification.details[field]} maxLength={max} required onBlur={() => editable && void run('fields', saveFields)} />
            </div>)}
            <div className="grid gap-3 sm:grid-cols-2">
              {VERIFICATION_SLOTS.map(({ slot, label }) => {
                const present = verification.documents.includes(slot)
                return <label key={slot} className="flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm has-[:disabled]:cursor-default has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
                  {present ? <Check className="size-5 text-primary" aria-hidden /> : <Upload className="size-5 text-muted-foreground" aria-hidden />}
                  <span className="flex-1">{label}</span>
                  <span className="text-muted-foreground">{busy === slot ? 'Mengunggah…' : present ? (editable ? 'Ganti' : 'Diunggah') : 'Pilih foto'}</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={`Unggah ${label}`}
                    onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void run(slot, () => uploadPhoto(slot, file)) }} />
                </label>
              })}
            </div>
            <p className="text-xs text-muted-foreground">Foto JPG, PNG, atau WebP, paling besar 5 MB. Pastikan nama dan foto di KTP terbaca jelas.</p>
            {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
            {editable && <div><Button type="submit">{busy === 'submit' ? 'Mengirim…' : 'Ajukan verifikasi'}</Button></div>}
          </fieldset>
        </form>}
    </CardContent>
  </Card>
}
