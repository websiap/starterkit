/** @jsxImportSource react */
import { Link, useOutletContext } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { PageHeader } from '@/ui/page'
import type { Workspace } from '@/ui/shared'
import { CopyText } from './CopyText'

export default function Home() {
  const { user } = useOutletContext<Workspace>()
  return <div className="max-w-3xl space-y-6">
    <PageHeader title={`Halo, ${user.display_name || user.username}.`} description="Simpan tautan dan catatan lewat aplikasi Karakeep di HP. Semuanya tersimpan di server ini." />
    <Card>
      <CardHeader>
        <CardTitle>Hubungkan aplikasi</CardTitle>
        <CardDescription>Butuh aplikasi Karakeep untuk Android atau iPhone.</CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="list-decimal space-y-5 pl-5 text-sm">
          <li className="space-y-2"><p>Buka aplikasi, lalu isi alamat server dengan:</p><CopyText text={window.location.origin} label="Salin alamat" /></li>
          <li>Masuk dengan email <strong className="break-all">{user.username}</strong> dan kata sandi Anda di situs ini.</li>
          <li>Selesai. Untuk menyimpan halaman dari aplikasi lain, bagikan ke Karakeep.</li>
        </ol>
      </CardContent>
    </Card>
    <p className="text-sm text-muted-foreground">Tidak ingin mengetik kata sandi di aplikasi? Buat <Link to="/app/api-keys" className="font-medium text-foreground underline underline-offset-4">kunci API</Link>, lalu pilih masuk dengan kunci API di aplikasi.</p>
  </div>
}
