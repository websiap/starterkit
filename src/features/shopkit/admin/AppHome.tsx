/** @jsxImportSource react */
import { useEffect } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Store } from 'lucide-react'
import type { Workspace } from '@/ui/shared'
import { EmptyState } from '@/ui/page'

// The store is run from /admin. An admin landing on /app goes there with a full page load: /admin is another SPA, so
// a router navigation would end on this one's 404. Any other account has nothing to do here (customers have their own
// accounts on the storefront), and is not sent to /admin, which would send it back.
export default function AppHome() {
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  useEffect(() => { if (admin) window.location.replace('/admin') }, [admin])
  if (admin) return null
  return <EmptyState icon={Store} title="Akun ini belum punya akses ke toko" description="Minta pemilik toko menjadikan akun Anda staf (admin)." />
}
