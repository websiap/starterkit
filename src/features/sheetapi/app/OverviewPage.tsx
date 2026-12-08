/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Activity, Copy, KeyRound, Server } from 'lucide-react'
import { StatCard } from '@/ui/StatCard'
import { EmptyState, PageHeader } from '@/ui/page'
import { Button } from '@/ui/components/button'
import type { Overview } from '../contract'
import { copyText } from './clipboard'

export default function OverviewPage() {
  const query = useQuery<Overview>({ queryKey: ['/api/admin/sheetapi/overview'] })
  const data = query.data

  return <div className="space-y-6">
    <PageHeader title="Beranda" description="Ringkasan layanan SheetAPI dan langkah awal untuk menghubungkan spreadsheet." />
    {query.isPending ? <div className="grid gap-4 sm:grid-cols-3"><StatCard label="Akun Google" value="—" loading /><StatCard label="Token aktif" value="—" loading /><StatCard label="Zona waktu default" value="—" loading /></div> : query.isError ? <EmptyState title="Ringkasan tidak dapat dimuat" description={query.error.message} action={<Button variant="outline" onClick={() => void query.refetch()}>Coba lagi</Button>} /> : data && <>
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Akun Google" value={data.accounts} icon={Server} hint={data.default_account ? `Default: ${data.default_account.name}` : 'Belum ada akun default'} />
        <StatCard label="Token aktif" value={data.active_tokens} icon={KeyRound} hint={`${data.tokens} token terdaftar`} />
        <StatCard label="Zona waktu default" value={`UTC${data.tz_offset >= 0 ? '+' : ''}${data.tz_offset}`} icon={Activity} hint="Digunakan untuk nilai tanggal dan waktu API" />
      </div>
      {(!data.accounts || !data.tokens) && <section className="space-y-3 rounded-lg border p-5">
        <h2 className="font-semibold">Mulai menggunakan SheetAPI</h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
          <li><Link className="font-medium text-foreground underline underline-offset-4" to="/app/accounts">Tambahkan akun Google Service Account</Link> dan bagikan spreadsheet kepadanya sebagai Editor.</li>
          <li><Link className="font-medium text-foreground underline underline-offset-4" to="/app/spreadsheets">Periksa spreadsheet</Link> yang dapat diakses akun tersebut.</li>
          <li><Link className="font-medium text-foreground underline underline-offset-4" to="/app/tokens">Buat token API</Link> untuk aplikasi yang akan terhubung.</li>
        </ol>
      </section>}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
        <div className="min-w-0"><p className="text-sm font-medium">API Base URL</p><code className="break-all text-sm text-muted-foreground">{data.base_url}</code></div>
        <Button variant="outline" onClick={() => void copyText(data.base_url)}><Copy />Salin URL</Button>
      </section>
    </>}
  </div>
}
