/** @jsxImportSource react */
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, BookOpen } from 'lucide-react'
import type { Merchant } from '@/features/merchants/contract'
import { readiness } from '@/features/merchants/app/readiness'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import type { Workspace } from '@/ui/shared'

export default function Home() {
  const { user } = useOutletContext<Workspace>()
  const { data } = useQuery<Merchant[]>({ queryKey: ['/api/admin/merchants'] })
  const ready = data?.filter((merchant) => readiness(merchant).every((step) => step.done)).length ?? 0

  return <div className="space-y-8">
    <div className="space-y-2">
      <p className="text-xs font-semibold tracking-[0.2em] text-primary">QRIS BRIDGE</p>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Halo, {user.username}.</h1>
      <p className="max-w-2xl text-muted-foreground">Terima QRIS di website Anda lewat outlet GoBiz sendiri. Bridge membuat tagihan, mencocokkan pembayaran yang masuk, lalu memberi tahu server Anda. Uang tidak pernah singgah di sini.</p>
    </div>
    <Card><CardContent className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <p className="text-sm text-muted-foreground">Merchant</p>
        <p className="text-2xl font-semibold tabular-nums">{data ? data.length : '…'}{data && data.length > 0 && <span className="ml-2 text-sm font-normal text-muted-foreground">{ready} siap terima bayar</span>}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline"><a href="/panduan" target="_blank" rel="noreferrer"><BookOpen />Panduan API</a></Button>
        <Button asChild><Link to="/app/merchants">{data?.length ? 'Kelola merchant' : 'Buat merchant pertama'}<ArrowRight /></Link></Button>
      </div>
    </CardContent></Card>
    <ol className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
      {['Buat merchant untuk website Anda.', 'Sambungkan GoBiz dan unggah gambar QRIS statis outlet.', 'Buat API key, isi callback URL, buat callback secret.', 'Kirim test.ping, lalu buat tagihan dari server Anda, atau tagihan manual dari dashboard.'].map((text, index) =>
        <li key={text} className="rounded-xl border p-4"><span className="mb-2 block text-xs font-semibold text-primary">LANGKAH {index + 1}</span>{text}</li>)}
    </ol>
  </div>
}
