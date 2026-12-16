/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { t } from '@/locale'

export default function Missing() {
  const base = window.location.pathname.startsWith('/admin') ? '/admin' : '/app'
  return <Card><CardContent className="flex flex-col items-center gap-4 py-12 text-center"><p className="text-xs font-semibold tracking-widest text-muted-foreground">{t('404 / TIDAK DITEMUKAN')}</p><h1 className="text-3xl font-semibold tracking-tight">{t('Halaman tidak ditemukan.')}</h1><p className="text-sm text-muted-foreground">{t('Alamatnya mungkin salah atau datanya sudah dihapus.')}</p><Button asChild><Link to={base}>{t('Kembali ke beranda')}</Link></Button></CardContent></Card>
}

