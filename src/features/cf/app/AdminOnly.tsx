/** @jsxImportSource react */
import { useEffect } from 'react'
import { useOutletContext } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { EmptyState } from '@/ui/page'
import type { Workspace } from '@/ui/shared'

/**
 * /app for an account that is not an admin: everything in CF Manager is admin-only.
 * When an admin lands here (after /setup or by clicking the brand link in combined areas), send them to /admin.
 */
export default function AdminOnly() {
  const { user } = useOutletContext<Workspace>()
  const isAdmin = user.role === 'admin'
  useEffect(() => { if (isAdmin) window.location.replace('/admin') }, [isAdmin])
  if (isAdmin) return null
  return <EmptyState icon={ShieldCheck} title="Hanya untuk admin" description="CF Manager memegang token API Cloudflare, jadi semua halamannya hanya terbuka untuk admin. Minta admin bila Anda butuh akses." />
}
