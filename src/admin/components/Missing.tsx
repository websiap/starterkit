/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { Button } from '@/admin/components/ui/button'
import { Card, CardContent } from '@/admin/components/ui/card'

export default function Missing() {
  return <Card><CardContent className="flex flex-col items-center gap-4 py-12 text-center"><p className="text-xs font-semibold tracking-widest text-muted-foreground">404 / TIDAK DITEMUKAN</p><h1 className="text-3xl font-semibold tracking-tight">Halaman tidak ditemukan.</h1><p className="text-sm text-muted-foreground">Konten mungkin sudah dihapus atau alamatnya tidak benar.</p><Button asChild><Link to="/admin">Kembali ke dashboard</Link></Button></CardContent></Card>
}

