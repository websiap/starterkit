/** @jsxImportSource react */
import { ShieldCheck } from 'lucide-react'
import { EmptyState } from '@/ui/page'

/** /app for an account that is not an admin: everything in CF Manager is admin-only. */
export default function AdminOnly() {
  return <EmptyState icon={ShieldCheck} title="Hanya untuk admin" description="CF Manager memegang token API Cloudflare, jadi semua halamannya hanya terbuka untuk admin. Minta admin bila Anda butuh akses." />
}
