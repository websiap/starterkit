/** @jsxImportSource react */
import { Link, useOutletContext } from 'react-router-dom'
import type { Workspace } from '@/admin/shared'
import { Button } from '@/admin/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/admin/components/ui/card'

export default function Dashboard() {
  const { user } = useOutletContext<Workspace>()
  return <div className="space-y-8">
    <div className="space-y-2"><p className="text-xs font-semibold tracking-[0.2em] text-primary">ADMIN</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Halo, {user.username}.</h1><p className="text-muted-foreground">Kelola akun dan pengaturan aplikasi dari sini.</p></div>
    {user.role === 'admin' && <Card className="max-w-xl"><CardHeader><CardTitle>Pengguna</CardTitle></CardHeader><CardContent className="space-y-4"><p className="text-sm text-muted-foreground">Buat akun dengan password sementara, ubah peran, atau nonaktifkan akun.</p><Button asChild><Link to="/admin/users">Kelola pengguna</Link></Button></CardContent></Card>}
  </div>
}
