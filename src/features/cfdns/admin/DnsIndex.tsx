/** @jsxImportSource react */
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Building2, ChevronRight, Globe, Search } from 'lucide-react'
import type { DnsZone, RecordHit } from '@/features/cfdns/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Card } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { EmptyState, PageHeader } from '@/ui/page'
import ZoneSheet from './ZoneSheet'

/** Debounced value, for search boxes. */
function useDebounced<T>(value: T, ms = 300) {
  const [current, setCurrent] = useState(value)
  useEffect(() => { const t = setTimeout(() => setCurrent(value), ms); return () => clearTimeout(t) }, [value, ms])
  return current
}

/** /admin/dns: every account's zones, and a search through every record (docs/cf-manager/SPEC.md "DNS"). */
export default function DnsIndex() {
  const { data: zones, error } = useQuery<DnsZone[]>({ queryKey: ['/api/admin/cfdns/zones'] })
  const [params, setParams] = useSearchParams()
  const openZone = zones?.find((z) => z.zone_id === params.get('zone')) ?? null
  const closeZone = () => setParams((current) => {
    const next = new URLSearchParams(current)
    next.delete('zone')
    next.delete('q')
    return next
  })
  const [q, setQ] = useState('')
  const term = useDebounced(q.trim())
  const hits = useQuery<RecordHit[]>({ queryKey: [`/api/admin/cfdns/search?q=${encodeURIComponent(term)}`], enabled: term.length >= 2 })
  const groups = useMemo(() => {
    const byAccount = new Map<string, { name: string; zones: DnsZone[] }>()
    for (const z of zones ?? []) {
      if (term && !`${z.name} ${z.account_name}`.toLowerCase().includes(term.toLowerCase())) continue
      const g = byAccount.get(z.account_id) ?? { name: z.account_name, zones: [] }
      g.zones.push(z)
      byAccount.set(z.account_id, g)
    }
    return [...byAccount]
  }, [zones, term])

  return <div className="space-y-6">
    <PageHeader title="DNS" description="Pilih domain untuk membuka dan mengubah record-nya; isi record selalu diambil langsung dari Cloudflare. Pencarian di bawah membaca snapshot semua akun." />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    <div className="relative max-w-xl"><Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" /><Input className="pl-8" placeholder="Cari domain, nama record, IP, atau target…" value={q} onChange={(e) => setQ(e.target.value)} /></div>

    {term.length >= 2 && <div className="space-y-2">
      <h2 className="text-sm font-medium">Record yang cocok {hits.data && <span className="text-muted-foreground tabular-nums">{hits.data.length}{hits.data.length === 100 ? '+' : ''}</span>}</h2>
      <Card className="py-0"><Table>
        <TableHeader><TableRow><TableHead>Tipe</TableHead><TableHead>Nama</TableHead><TableHead>Isi</TableHead><TableHead>Akun</TableHead></TableRow></TableHeader>
        <TableBody>
          {hits.data?.map((h) => <TableRow key={h.record_id}>
            <TableCell><Badge variant="secondary">{h.type}</Badge></TableCell>
            <TableCell><Link className="font-medium hover:underline" to={`/admin/dns?zone=${h.zone_id}&q=${encodeURIComponent(h.name)}`}>{h.name}</Link></TableCell>
            <TableCell className="max-w-96 truncate font-mono text-xs" title={h.content}>{h.content}</TableCell>
            <TableCell className="text-muted-foreground">{h.account_name}</TableCell>
          </TableRow>)}
          {hits.data && !hits.data.length && <TableRow><TableCell colSpan={4} className="py-6 text-center text-muted-foreground">Tidak ada record yang cocok.</TableCell></TableRow>}
          {hits.error && <TableRow><TableCell colSpan={4} className="py-6 text-center text-destructive">{hits.error.message}</TableCell></TableRow>}
        </TableBody>
      </Table></Card>
    </div>}

    {zones && !zones.length && <EmptyState icon={Globe} title="Belum ada domain" description="Domain muncul setelah token ditambahkan dan disinkronkan." />}
    {groups.map(([accountId, g]) => <Card key={accountId} className="gap-0 py-0">
      <div className="flex items-center gap-2 border-b px-5 py-3"><Building2 className="size-4 text-muted-foreground" /><b>{g.name}</b><span className="text-sm text-muted-foreground">{g.zones.length} domain</span></div>
      <ul className="divide-y">{g.zones.map((z) => <li key={z.zone_id}>
        <Link to={`/admin/dns?zone=${z.zone_id}`} className="flex items-center gap-3 px-5 py-2.5 text-sm hover:bg-muted/50">
          <Globe className="size-4 text-muted-foreground" /><span className="font-medium">{z.name}</span>
          {z.status !== 'active' && <Badge variant="warning">{z.status === 'pending' ? 'menunggu NS' : z.status}</Badge>}
          {!z.canEdit && <Badge variant="outline">hanya baca</Badge>}
          <span className="ml-auto text-muted-foreground tabular-nums">{z.records} record · {z.plan || '–'}</span><ChevronRight className="size-4 text-muted-foreground" />
        </Link>
      </li>)}</ul>
    </Card>)}
    <ZoneSheet zone={openZone} initialQ={params.get('q')} onClose={closeZone} />
  </div>
}
