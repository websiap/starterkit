/** @jsxImportSource react */
import Profile from '@/features/auth/Profile'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'

/** The starter's profile page of both areas (`replace` in src/project/config.ts), with the way to delete the account below it. */
export default function ProfilePage() {
  return <div className="space-y-6">
    <Profile />
    <Card className="max-w-xl">
      <CardHeader><CardTitle>Hapus akun</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">Menghapus akun WebSIAP Anda. Aplikasi yang sudah terpasang tetap berjalan. Halaman berikutnya menjelaskan apa yang dihapus dan meminta konfirmasi.</p>
        {/* A full page load: /admin is another SPA. */}
        <Button asChild variant="outline"><a href="/app/hapus-akun">Hapus akun saya</a></Button>
      </CardContent>
    </Card>
  </div>
}
