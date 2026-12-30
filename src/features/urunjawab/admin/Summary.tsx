/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import type { AdminSummary } from '../contract'
import { nf } from '../format'
import { LINK } from '../app/styles'

export default function Summary() {
  const { data, error } = useQuery<AdminSummary>({ queryKey: ['/api/admin/urunjawab/summary'] })
  const todo = data ? [!data.google && 'Login Google belum aktif, jadi anggota belum bisa mendaftar.', !data.turnstile && 'Turnstile belum diisi.'].filter(item => item !== false) : []
  const box = 'max-w-4xl space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-4'
  const link = (to: string, n: number | undefined): ReactNode => n ? <Link className="text-primary hover:underline" to={to}>{nf(n)}</Link> : nf(n ?? 0)
  return <div className="space-y-6">
    <PageHeader title="Ringkasan" description="Keadaan komunitas dan yang perlu dikerjakan." />
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    {todo.length > 0 && <section className={box}><h2 className="text-sm font-semibold">Pengaturan yang belum selesai</h2>
      <ul className="list-disc space-y-1 pl-5 text-sm">{todo.map(item => <li key={item}>{item}</li>)}</ul><Link className={`text-sm ${LINK}`} to="/admin/settings">Buka pengaturan</Link></section>}
    {data && !data.tags && <section className={box}><h2 className="text-sm font-semibold">Buat tag pertama</h2>
      <p className="text-sm">Belum ada tag, jadi pertanyaan anggota dikirim tanpa tag. Tag dibuat saat kamu mengajukan pertanyaan, atau menyunting pertanyaan yang sudah ada.</p><a className={`text-sm ${LINK}`} href="/tanya">Ajukan pertanyaan bertag</a></section>}
    <div className="grid max-w-4xl grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard label="Anggota" loading={!data} value={nf(data?.members ?? 0)} /><StatCard label="Pertanyaan" loading={!data} value={nf(data?.questions ?? 0)} />
      <StatCard label="Menunggu ditinjau" loading={!data} value={link('/app/moderasi', data?.waiting)} /><StatCard label="Laporan terbuka" loading={!data} value={link('/app/moderasi?tab=laporan', data?.reports)} />
    </div>
  </div>
}
