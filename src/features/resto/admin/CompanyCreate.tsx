/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { ACCOUNT_IDENTIFIER_PATTERN, type Company } from '../contract'

/** Only starter admins create companies, and every company starts with an existing account as its first admin. */
export default function CompanyCreate() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState<{ company: Company; admin: string }[]>([])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const data = new FormData(form)
    setBusy(true); setError('')
    try {
      const adminUsername = String(data.get('adminUsername') ?? '').trim()
      const { company } = await request<{ company: Company }>('/api/admin/resto/companies', 'POST', { name: data.get('name'), adminUsername })
      setCreated((list) => [...list, { company, admin: adminUsername }])
      toast.success(`Perusahaan ${company.name} dibuat.`)
      form.reset()
    } catch (e) { setError(e instanceof Error ? e.message : 'Gagal membuat perusahaan.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Perusahaan restoran</h1>
      <p className="text-sm text-muted-foreground">Buat perusahaan dan tunjuk akun yang sudah ada sebagai admin pertamanya. Status admin starter tidak memberi akses ke data restoran; akses mengikuti keanggotaan perusahaan.</p>
    </div>
    <Card className="max-w-xl">
      <CardHeader><CardTitle>Perusahaan baru</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4">
          <fieldset disabled={busy} className="grid gap-4">
            <div className="space-y-2"><Label htmlFor="company-name">Nama perusahaan</Label><Input id="company-name" name="name" required maxLength={100} autoComplete="off" /></div>
            <div className="space-y-2">
              <Label htmlFor="company-admin">Username atau email admin pertama</Label>
              <Input id="company-admin" name="adminUsername" required minLength={3} maxLength={254} pattern={ACCOUNT_IDENTIFIER_PATTERN} autoComplete="off" aria-describedby="company-admin-help" />
              <p id="company-admin-help" className="text-xs text-muted-foreground">Akun harus sudah ada dan aktif. Isi username atau email yang terverifikasi (termasuk email Google yang menunggu masuk pertama kali). Jika email tidak ditemukan, gunakan username dari halaman Pengguna. Boleh akun Anda sendiri.</p>
            </div>
          </fieldset>
          {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
          <div><Button type="submit" disabled={busy}>{busy ? 'Membuat…' : 'Buat perusahaan'}</Button></div>
        </form>
      </CardContent>
    </Card>
    {created.length > 0 && <div className="space-y-2" role="status">
      <h2 className="text-sm font-medium">Dibuat pada sesi ini</h2>
      <ul className="text-sm text-muted-foreground">{created.map(({ company, admin }) => <li key={company.id}>{company.name} · admin pertama: {admin}</li>)}</ul>
    </div>}
  </div>
}
