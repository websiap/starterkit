/** @jsxImportSource react */
import { Link, useOutletContext } from 'react-router-dom'
import { PackagePlus } from 'lucide-react'
import { Button } from '@/ui/components/button'
import type { Workspace } from '@/ui/shared'

// `/app`: a member's home.
export default function Home() {
  const { user } = useOutletContext<Workspace>()
  return <div className="max-w-2xl space-y-4">
    <h1 className="text-3xl font-semibold tracking-tight">Halo, {user.username}.</h1>
    <p className="text-muted-foreground">Pasang aplikasi ke akun Cloudflare Anda sendiri. Aplikasi dan datanya berada di akun Anda; installer tidak menyimpan token maupun rahasia aplikasi.</p>
    <Button asChild><Link to="/app/pasang"><PackagePlus />Pasang aplikasi</Link></Button>
  </div>
}
