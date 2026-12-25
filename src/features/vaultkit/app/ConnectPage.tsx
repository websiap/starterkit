/** @jsxImportSource react */
// /app/connect: how to reach the vault from the Bitwarden apps, and the emergency sheet. Optional: the vault works in the browser alone.
import { useOutletContext } from 'react-router-dom'
import { Copy, Printer, RefreshCw } from 'lucide-react'
import type { Workspace } from '@/ui/shared'
import { PageHeader } from '@/ui/page'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { copyText } from './copy'
import { useSheet, useStatus } from './status'

export default function ConnectPage() {
  const { user } = useOutletContext<Workspace>()
  const { status, error, load } = useStatus()
  const { print } = useSheet(user.username)
  const url = window.location.origin

  return <div className="max-w-2xl space-y-6">
    <PageHeader title="Hubungkan aplikasi" description="Tidak wajib: brankas bisa dipakai langsung di web ini. Dengan aplikasi Bitwarden, kata sandi terisi otomatis di situs dan ponsel Anda." />
    {error && <Alert variant="destructive" role="alert"><AlertDescription className="space-y-2"><p>{error}</p><Button type="button" variant="outline" size="sm" onClick={() => void load()}><RefreshCw /> Coba lagi</Button></AlertDescription></Alert>}
    {status && !status.exists && <Alert role="note"><AlertDescription><span>Aktifkan brankas dulu di halaman <a className="font-medium underline" href="/app">Brankas</a>.</span></AlertDescription></Alert>}
    <Card>
      <CardHeader>
        <CardTitle>Aplikasi Bitwarden</CardTitle>
        <CardDescription>Ekstensi browser, Android, iPhone, Windows, Mac, dan Linux.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="server-url">Alamat server (Server URL)</Label>
          <div className="flex gap-2">
            <Input id="server-url" readOnly value={url} onFocus={event => event.currentTarget.select()} className="min-w-0 flex-1 bg-muted font-mono" />
            <Button type="button" variant="outline" onClick={() => void copyText(url, 'Alamat server')}><Copy /> Salin</Button>
          </div>
        </div>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          <li>Unduh aplikasinya dari <a className="underline" href="https://bitwarden.com/download/" target="_blank" rel="noopener noreferrer">bitwarden.com/download</a>.</li>
          <li>Di layar masuk, pilih <strong>Self-hosted</strong> (atau ikon pengaturan server), lalu tempel alamat server di atas.</li>
          <li>Masuk dengan email <strong className="break-all">{user.username}</strong> dan <strong>master password</strong>, bukan kata sandi akun.</li>
        </ol>
        {status?.exists && <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>{status.apps === 0 ? 'Belum ada aplikasi yang masuk.' : `${status.apps} aplikasi sudah masuk.`}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => void load()}><RefreshCw /> Periksa lagi</Button>
        </div>}
      </CardContent>
    </Card>
    <Card>
      <CardHeader>
        <CardTitle>Lembar darurat</CardTitle>
        <CardDescription>Cetak, tulis master password di sana, lalu simpan di tempat aman. Tanpa master password, isi brankas tidak bisa dibuka siapa pun.</CardDescription>
      </CardHeader>
      <CardContent><Button type="button" variant="outline" onClick={print}><Printer /> Cetak lembar darurat</Button></CardContent>
    </Card>
  </div>
}
