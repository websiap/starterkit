/** @jsxImportSource react */
import { useLocation, useSearchParams } from 'react-router-dom'
import Profile from '@/features/auth/Profile'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import DeleteAccount, { DELETE_PATH } from './DeleteAccount'

/** The starter's profile page of both areas (`replace` in src/project/config.ts), with the way to delete the account below it.
 *  Deleting is a view of this page (DELETE_PATH), so the sidebar and the title say Profil. */
export default function ProfilePage() {
  const [params] = useSearchParams()
  const { pathname } = useLocation()
  if (params.has('hapus') && pathname.startsWith('/app')) return <DeleteAccount />
  return <div className="space-y-6">
    <Profile />
    <Card className="max-w-xl">
      <CardHeader><CardTitle>Hapus akun</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">Menghapus akun WebSIAP Anda. Aplikasi yang sudah terpasang tetap berjalan. Halaman berikutnya menjelaskan apa yang dihapus dan meminta konfirmasi.</p>
        {/* A full page load: /admin is another SPA. */}
        <Button asChild variant="outline"><a href={DELETE_PATH}>Hapus akun saya</a></Button>
      </CardContent>
    </Card>
  </div>
}
