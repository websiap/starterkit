/** @jsxImportSource react */
import { useEffect } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Database } from 'lucide-react'
import type { Workspace } from '@/ui/shared'
import { EmptyState } from '@/ui/page'

// Everything to manage lives in /admin. An admin landing on /app goes there with a full page load: /admin is another
// SPA, so a router navigation would end on this one's 404. Another account has nothing to do here (the API needs no
// account) and is not sent to /admin, which would send it back.
export default function AppHome() {
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  useEffect(() => { if (admin) window.location.replace('/admin') }, [admin])
  if (admin) return null
  return <EmptyState icon={Database} title="Tidak ada yang perlu dikelola di sini"
    description="API data wilayah bisa dipakai tanpa akun. Lihat dokumentasinya di halaman publik." />
}
