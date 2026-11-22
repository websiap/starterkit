/** @jsxImportSource react */
import { useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Cable, Globe, History, KeyRound } from 'lucide-react'
import type { ActivityKind, ActivityPage, Token } from '@/features/cf/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

const ICON = { token: KeyRound, dns: Globe, tunnel: Cable }
const when = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const select = 'h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs'

/** Every change the app made on Cloudflare, newest first, kept 90 days (docs/cf-manager/SPEC.md "Activity log"). */
export default function Activity() {
  const [kind, setKind] = useState<ActivityKind | ''>('')
  const [account, setAccount] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const { data: tokens } = useQuery<Token[]>({ queryKey: ['/api/admin/cf/tokens'] })
  const query = new URLSearchParams({ ...(kind ? { kind } : {}), ...(account ? { account } : {}) })
  const pages = useInfiniteQuery({
    queryKey: ['/api/admin/cf/activity', kind, account],
    queryFn: ({ pageParam }) => request<ActivityPage>(`/api/admin/cf/activity?${query}${pageParam ? `${query.size ? '&' : ''}before=${pageParam}` : ''}`),
    initialPageParam: 0,
    getNextPageParam: (last) => last.next ?? undefined,
  })
  const items = pages.data?.pages.flatMap((p) => p.items) ?? []
  const accounts = (tokens ?? []).flatMap((t) => t.accounts).sort((a, b) => a.name.localeCompare(b.name))

  return <div className="space-y-6">
    <PageHeader title="Aktivitas" description="Setiap perubahan yang dibuat aplikasi ini di Cloudflare, dengan isi sebelum dan sesudah. Disimpan 90 hari dan ikut di backup. Perubahan langsung di dashboard Cloudflare tidak tercatat di sini."
      actions={<>
        <select className={select} value={kind} onChange={(e) => setKind(e.target.value as ActivityKind | '')} aria-label="Jenis"><option value="">Semua jenis</option><option value="dns">DNS</option><option value="tunnel">Tunnel</option><option value="token">Token</option></select>
        <select className={select} value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Akun"><option value="">Semua akun</option>{accounts.map((a) => <option key={a.account_id} value={a.account_id}>{a.name}</option>)}</select>
      </>} />
    {pages.error && <Alert variant="destructive"><AlertDescription>{pages.error.message}</AlertDescription></Alert>}
    {pages.data && !items.length ? <EmptyState icon={History} title="Belum ada aktivitas" description="Perubahan token, DNS, dan tunnel dari aplikasi ini muncul di sini." />
    : <Card className="gap-0 divide-y py-0">
      {items.map((x) => {
        const Icon = ICON[x.kind]
        return <div key={x.id}>
          <button type="button" className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-muted/40" onClick={() => setOpen(open === x.id ? null : x.id)} aria-expanded={open === x.id}>
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted"><Icon className="size-4" /></span>
            <span className="min-w-0 flex-1"><span className="block text-sm"><b>{x.action}</b> <span className="font-mono text-xs">{x.target}</span></span>{x.account_name && <span className="block text-xs text-muted-foreground">{x.account_name}</span>}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{when.format(new Date(x.at))}</span>
          </button>
          {open === x.id && <div className="grid gap-3 px-5 pb-4 text-xs sm:grid-cols-2 sm:pl-16">
            <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3"><div className="mb-1 font-medium text-destructive">Sebelum</div><div className="font-mono break-all whitespace-pre-wrap">{x.before ?? '—'}</div></div>
            <div className="rounded-md border border-success/30 bg-success/5 p-3"><div className="mb-1 font-medium text-success">Sesudah</div><div className="font-mono break-all whitespace-pre-wrap">{x.after ?? '—'}</div></div>
          </div>}
        </div>
      })}
    </Card>}
    {pages.hasNextPage && <div className="flex justify-center"><Button variant="outline" disabled={pages.isFetchingNextPage} onClick={() => pages.fetchNextPage()}>Muat lebih banyak</Button></div>}
  </div>
}
