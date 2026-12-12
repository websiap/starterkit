/** @jsxImportSource react */
import { Navigate, useOutletContext } from 'react-router-dom'
import { Database } from 'lucide-react'
import type { Workspace } from '@/ui/shared'
import { EmptyState } from '@/ui/page'

// Everything to manage lives in /admin. An admin landing on /app goes there; another account has nothing to do here
// (the API needs no account) and is not sent to /admin, which would send it back.
export default function AppHome() {
  const { user } = useOutletContext<Workspace>()
  if (user.role === 'admin') return <Navigate to="/admin" replace />
  return <EmptyState icon={Database} title="Tidak ada yang perlu dikelola di sini"
    description="API data wilayah bisa dipakai tanpa akun. Lihat dokumentasinya di halaman publik." />
}
