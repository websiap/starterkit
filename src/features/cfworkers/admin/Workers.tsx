/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Building2, Lock, Search } from 'lucide-react'
import type { Worker, WorkersPage } from '@/features/cfworkers/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { PageHeader } from '@/ui/page'
import { WorkerSheet } from './WorkerSheet'
import { WorkerTable, workerText } from './WorkerTable'

const select = 'h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'

/** /admin/workers: Workers per account, read-only (docs/cf-manager/SPEC.md "Workers"). `?account=` shows one account. */
export default function Workers() {
  const { data, error } = useQuery<WorkersPage>({ queryKey: ['/api/admin/cfworkers'] })
  const [params, setParams] = useSearchParams()
  const only = params.get('account') ?? ''
  const [q, setQ] = useState('')
  const term = q.trim().toLowerCase()
  // A Worker matches on its name, domains, routes, or account name; while searching, accounts without a match are hidden.
  const matches = (w: Worker) => !term || workerText(w).includes(term)
  const [open, setOpen] = useState<Worker | null>(null)
  const accounts = (data?.accounts ?? []).filter((a) => (!only || a.account_id === only) && (!term || data!.workers.some((w) => w.account_id === a.account_id && matches(w))))
  return <div className="space-y-6">
    <PageHeader title="Workers" description="Worker di setiap akun beserta custom domain dan route-nya, hanya baca. Dibaca dari snapshot, diperbarui setiap sinkronisasi."
      actions={<select className={select} value={only} aria-label="Akun" onChange={(e) => setParams(e.target.value ? { account: e.target.value } : {})}>
        <option value="">Semua akun</option>{data?.accounts.map((a) => <option key={a.account_id} value={a.account_id}>{a.name}</option>)}
      </select>} />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!!data?.workers.length && <div className="relative max-w-md">
      <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
      <Input className="pl-8" placeholder="Cari Worker, URL, route, repo GitHub, atau akun…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari Worker" />
    </div>}
    {term && data && !accounts.length && <p className="py-8 text-center text-sm text-muted-foreground">Tidak ada Worker yang cocok dengan “{q.trim()}”.</p>}
    {accounts.map((a) => {
      const workers = data!.workers.filter((w) => w.account_id === a.account_id && matches(w))
      return <Card key={a.account_id} className="gap-0 py-0">
        <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3"><Building2 className="size-4 text-muted-foreground" /><b>{a.name}</b>
          {a.canRead && <span className="text-sm text-muted-foreground">{workers.length} Worker</span>}
          {a.canRead && !a.canRoutes && <span className="text-xs text-muted-foreground">· route tidak terbaca (token kurang izin Workers Routes)</span>}</div>
        {a.canRead ? <WorkerTable workers={workers} empty="Belum ada Worker di akun ini." onOpen={setOpen} />
          : <div className="flex flex-wrap items-center gap-3 px-5 py-4 text-sm text-muted-foreground"><Lock className="size-4" />Token akun ini belum bisa membaca Workers.
            <Button variant="outline" size="sm" className="ml-auto" asChild><Link to={`/admin/akun#token-${a.token_id}`}>Ganti token</Link></Button></div>}
      </Card>
    })}
    <WorkerSheet worker={open} onClose={() => setOpen(null)} />
  </div>
}
