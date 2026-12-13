/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { CircleAlert, Loader2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { date } from '@/ui/shared'
import type { AdminInstallation, InstallationsSummary } from '../contract'

// `/admin/pemasangan`: who installed what, and how many run each version (to know who still runs an old one). The
// admin sees records only: the apps run in members' own accounts, out of the installer's reach.
export default function Installations() {
  const { data, error } = useQuery<{ installations: AdminInstallation[]; summary: InstallationsSummary }>({ queryKey: ['/api/admin/installations'] })
  const usecases = [...new Set(data?.summary.map(row => row.usecase) ?? [])]

  return <div className="max-w-6xl space-y-6">
    <header className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Pemasangan</h1>
      <p className="text-muted-foreground">Catatan pemasangan dan pembaruan oleh pengguna. Installer tidak bisa mengakses aplikasi mereka: tidak ada token yang disimpan.</p>
    </header>
    {error ? <Alert variant="destructive"><CircleAlert /><AlertDescription>{error.message}</AlertDescription></Alert>
      : !data ? <Loader2 className="animate-spin" />
      : <>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{usecases.map(usecase => {
          const rows = data.summary.filter(row => row.usecase === usecase)
          return <Card key={usecase} className="gap-3">
            <CardHeader><CardTitle className="flex items-baseline justify-between">{usecase}<span className="text-2xl tabular-nums">{rows.reduce((sum, row) => sum + row.count, 0)}</span></CardTitle></CardHeader>
            <CardContent className="flex flex-wrap gap-1.5">{rows.map(row => <Badge key={row.version} variant="secondary">v{row.version} · {row.count}</Badge>)}</CardContent>
          </Card>
        })}</div>
        {!data.installations.length ? <p className="text-sm text-muted-foreground">Belum ada pemasangan.</p>
          : <div className="rounded-lg border"><Table>
            <TableHeader><TableRow><TableHead>Pengguna</TableHead><TableHead>Aplikasi</TableHead><TableHead>Alamat</TableHead><TableHead>Akun Cloudflare</TableHead><TableHead>Diperbarui</TableHead></TableRow></TableHeader>
            <TableBody>{data.installations.map(row => <TableRow key={row.id}>
              <TableCell>{row.username}</TableCell>
              <TableCell>{row.usecase} <span className="text-muted-foreground">v{row.version}</span></TableCell>
              <TableCell><a className="underline" href={`https://${row.host}`} target="_blank" rel="noreferrer">{row.host}</a></TableCell>
              <TableCell>{row.account_name}</TableCell>
              <TableCell>{date.format(new Date(row.updated_at))}</TableCell>
            </TableRow>)}</TableBody>
          </Table></div>}
        {data.installations.length === 500 && <p className="text-xs text-muted-foreground">Menampilkan 500 pemasangan terbaru.</p>}
      </>}
  </div>
}
