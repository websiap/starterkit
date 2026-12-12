/** @jsxImportSource react */
import { Navigate, useOutletContext } from 'react-router-dom'
import { Store } from 'lucide-react'
import type { Workspace } from '@/ui/shared'
import { EmptyState } from '@/ui/page'

// The store is run from /admin. An admin landing on /app goes there; any other account has nothing to do here
// (customers have their own accounts on the storefront), and is not sent to /admin, which would send it back.
export default function AppHome() {
  const { user } = useOutletContext<Workspace>()
  if (user.role === 'admin') return <Navigate to="/admin" replace />
  return <EmptyState icon={Store} title="Akun ini belum punya akses ke toko" description="Minta pemilik toko menjadikan akun Anda staf (admin)." />
}
