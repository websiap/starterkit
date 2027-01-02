/** @jsxImportSource react */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Cable, Cloud, CloudOff, Cpu, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { CopyButton, SearchInput, shortAccountName } from '@/features/cf/admin/shared'
import { PROXIABLE, RECORD_TYPES, type DnsRecord, type DnsZone, type RecordInput, type RecordType, type ZoneRecords } from '@/features/cfdns/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'

const ttlText = (ttl: number) => (ttl === 1 ? 'Otomatis' : ttl % 86400 === 0 ? `${ttl / 86400} hari` : ttl % 3600 === 0 ? `${ttl / 3600} jam` : ttl % 60 === 0 ? `${ttl / 60} menit` : `${ttl} dtk`)

/**
 * A zone's records in a right-hand sheet over /admin/dns (`?zone=<zone id>`, and `?q=` to prefill the search), live from
 * Cloudflare (docs/cf-manager/SPEC.md "DNS"). `zone` is null while closed; the last zone stays rendered during the
 * closing animation.
 */
export default function ZoneSheet({ zone, initialQ, onClose }: { zone: DnsZone | null; initialQ: string | null; onClose: () => void }) {
  const last = useRef<DnsZone | null>(null)
  if (zone) last.current = zone
  const shown = zone ?? last.current
  return <Sheet open={zone !== null} onOpenChange={(open) => { if (!open) onClose() }}>
    <SheetContent className="w-full gap-0 p-0 sm:max-w-4xl">
      {shown && <ZoneRecordsView key={shown.zone_id} zone={shown} initialQ={initialQ} />}
    </SheetContent>
  </Sheet>
}

function ZoneRecordsView({ zone, initialQ }: { zone: DnsZone; initialQ: string | null }) {
  const base = `/api/admin/cfdns/${zone.account_id}/${zone.zone_id}/records`
  const { data, error, isFetching, dataUpdatedAt } = useQuery<ZoneRecords>({ queryKey: [base] })
  const [type, setType] = useState<string>('')
  const [q, setQ] = useState(initialQ ?? '')
  useEffect(() => { if (initialQ) setQ(initialQ) }, [initialQ])
  const [editing, setEditing] = useState<DnsRecord | 'new' | null>(null)
  const [removing, setRemoving] = useState<DnsRecord | null>(null)

  const all = data?.records ?? []
  const count = (t: string) => all.filter((r) => !t || r.type === t).length
  const presentTypes = RECORD_TYPES.filter((t) => count(t) > 0)
  useEffect(() => { if (type && data && count(type) === 0) setType('') }, [type, data, all.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = all.filter((r) => (!type || r.type === type) && (!q || `${r.name} ${r.content}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => RECORD_TYPES.indexOf(a.type as RecordType) - RECORD_TYPES.indexOf(b.type as RecordType) || a.name.localeCompare(b.name))
  const relative = (name: string) => (name === zone.name ? '@' : name.replace(new RegExp(`\\.${zone.name.replace(/\./g, '\\.')}$`), ''))

  return <>
    <SheetHeader className="border-b">
      <SheetTitle>{zone.name}</SheetTitle>
      <SheetDescription title={zone.account_name}>
        {shortAccountName(zone.account_name)} · {isFetching ? 'mengambil dari Cloudflare…' : data ? `data langsung, diambil ${new Date(dataUpdatedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}` : ''}{data && !data.canEdit && ' · hanya baca (token kurang izin DNS)'}
      </SheetDescription>
    </SheetHeader>
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-[3px]" role="tablist">
          {['', ...presentTypes].map((t) => <button key={t} role="tab" aria-selected={type === t} onClick={() => setType(t)}
            className="rounded-md px-2.5 py-1 text-sm font-medium text-foreground/70 aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-sm">
            {t || 'Semua'} <span className="text-xs tabular-nums text-muted-foreground">{count(t)}</span></button>)}
        </div>
        <Button className="ml-auto" disabled={!data?.canEdit} onClick={() => setEditing('new')}><Plus />Tambah record</Button>
      </div>
      <SearchInput value={q} onChange={setQ} placeholder="Cari nama atau isi di domain ini…" className="w-full" />

      <div className="rounded-lg border">
        <div className="sm:hidden">
          {!data && !error && <div className="divide-y">
            {[0, 1, 2].map((i) => <div key={i} className="space-y-2 p-3"><Skeleton className="h-4 w-36" /><Skeleton className="h-3 w-full" /></div>)}
          </div>}
          {shown.length > 0 && <ul role="list" className="divide-y">
            {shown.map((r) => <li key={r.id} className={`space-y-2 p-3 ${r.tunnel ? 'bg-muted/30' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                  <Badge variant="secondary" className="shrink-0">{r.type}</Badge>
                  <span className="min-w-0 break-all text-sm font-medium">{relative(r.name)}</span>
                  {r.worker && <Badge variant="outline" className="max-w-full whitespace-normal text-left" title={`Custom domain Worker ${r.worker}`}><Cpu />Worker {r.worker}</Badge>}
                  {r.tunnel && <Link to={`/admin/tunnel/${zone.account_id}/${r.tunnel}`} className="inline-flex">
                    <Badge variant="outline" className="hover:bg-accent" title="Dikelola tunnel — klik untuk buka editor tunnel"><Cable />Tunnel<ExternalLink className="size-3" /></Badge>
                  </Link>}
                </div>
                <div className="-mt-1 -mr-1.5 flex shrink-0 items-center">
                  {r.tunnel ? <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" asChild>
                    <Link to={`/admin/tunnel/${zone.account_id}/${r.tunnel}`}>Buka</Link>
                  </Button>
                    : data?.canEdit && <>
                      <Button variant="ghost" size="icon" className="size-8" aria-label={`Ubah ${r.name}`} onClick={() => setEditing(r)}><Pencil /></Button>
                      <Button variant="ghost" size="icon" className="size-8 text-destructive" aria-label={`Hapus ${r.name}`} onClick={() => setRemoving(r)}><Trash2 /></Button>
                    </>}
                </div>
              </div>
              <div className="flex items-start gap-1">
                <span className="min-w-0 flex-1 break-all font-mono text-xs text-foreground" title={r.content}>
                  {r.priority != null && r.type === 'MX' && <span className="text-muted-foreground">{r.priority} </span>}{r.content}
                </span>
                <CopyButton text={r.content} label={`Salin isi ${r.name}`} successMessage="Isi record disalin" />
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                {r.proxiable && (r.proxied
                  ? <span className="inline-flex items-center gap-1 text-warning"><Cloud className="size-3.5 fill-current" />Proxied</span>
                  : <span className="inline-flex items-center gap-1"><CloudOff className="size-3.5" />DNS saja</span>)}
                {r.proxiable && <span>·</span>}
                <span>TTL {ttlText(r.ttl)}</span>
              </div>
            </li>)}
          </ul>}
          {data && !shown.length && <div className="px-4 py-10 text-center text-sm text-muted-foreground">{q ? 'Tidak ada record yang cocok.' : `Belum ada record${type ? ` ${type}` : ''}.`}</div>}
        </div>
        <div className="hidden sm:block"><Table>
          <TableHeader><TableRow><TableHead>Tipe</TableHead><TableHead>Nama</TableHead><TableHead>Isi</TableHead><TableHead>Proxy</TableHead><TableHead>TTL</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {!data && !error && [0, 1, 2].map((i) => <TableRow key={i}><TableCell colSpan={6}><Skeleton className="h-5 w-full" /></TableCell></TableRow>)}
            {shown.map((r) => <TableRow key={r.id} className={r.tunnel ? 'group bg-muted/30' : 'group'}>
              <TableCell><Badge variant="secondary">{r.type}</Badge></TableCell>
              <TableCell className="font-medium">
                <span className="mr-1.5">{relative(r.name)}</span>
                {r.worker && <Badge variant="outline" title={`Custom domain Worker ${r.worker}`}><Cpu />Worker {r.worker}</Badge>}
                {r.tunnel && <Link to={`/admin/tunnel/${zone.account_id}/${r.tunnel}`} className="inline-flex align-middle">
                  <Badge variant="outline" className="hover:bg-accent" title="Dikelola tunnel — klik untuk buka editor tunnel"><Cable />Tunnel<ExternalLink className="size-3" /></Badge>
                </Link>}
              </TableCell>
              <TableCell className="max-w-72">
                <div className="flex items-center gap-1">
                  <span className="truncate font-mono text-xs" title={r.content}>
                    {r.priority != null && r.type === 'MX' && <span className="text-muted-foreground">{r.priority} </span>}{r.content}
                  </span>
                  <CopyButton text={r.content} label={`Salin isi ${r.name}`} successMessage="Isi record disalin" className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100" />
                </div>
              </TableCell>
              <TableCell>{r.proxiable ? (r.proxied
                ? <span className="inline-flex items-center gap-1 text-xs text-warning"><Cloud className="size-4 fill-current" />Proxied</span>
                : <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><CloudOff className="size-4" />DNS saja</span>) : <span className="text-muted-foreground">–</span>}</TableCell>
              <TableCell className="text-xs text-muted-foreground">{ttlText(r.ttl)}</TableCell>
              <TableCell className="text-right whitespace-nowrap">
                {r.tunnel ? <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" asChild>
                  <Link to={`/admin/tunnel/${zone.account_id}/${r.tunnel}`}>Buka tunnel</Link>
                </Button>
                  : data?.canEdit && <>
                    <Button variant="ghost" size="icon" className="size-8" aria-label={`Ubah ${r.name}`} onClick={() => setEditing(r)}><Pencil /></Button>
                    <Button variant="ghost" size="icon" className="size-8 text-destructive" aria-label={`Hapus ${r.name}`} onClick={() => setRemoving(r)}><Trash2 /></Button>
                  </>}
              </TableCell>
            </TableRow>)}
            {data && !shown.length && <TableRow><TableCell colSpan={6} className="py-10 text-center text-muted-foreground">{q ? 'Tidak ada record yang cocok.' : `Belum ada record${type ? ` ${type}` : ''}.`}</TableCell></TableRow>}
          </TableBody>
        </Table></div>
        {data && <div className="border-t px-4 py-2 text-xs text-muted-foreground">{shown.length} dari {all.length} record. Record CNAME milik tunnel diubah dari halaman Tunnel.</div>}
      </div>
      <p className="text-xs text-muted-foreground">Perubahan tercatat di <Link className="underline underline-offset-2" to="/admin/aktivitas">Aktivitas</Link>.</p>
    </div>

    <RecordDialog editing={editing} zone={zone.name} base={base} relative={relative} onClose={() => setEditing(null)} />
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus record"
      title="Hapus record ini?" description={removing ? `${removing.type} ${removing.name} → ${removing.content}. Penghapusan di Cloudflare permanen; isinya tersimpan di Aktivitas 90 hari, jadi bisa dibuat ulang secara manual.` : ''}
      onConfirm={async () => {
        if (!removing) return
        await request(`${base}/${removing.id}`, 'DELETE')
        toast.success(`Record ${removing.type} ${removing.name} dihapus.`)
      }} />
  </>
}

type Form = { type: RecordType; name: string; content: string; ttl: number; proxied: boolean; priority: string; srv: { priority: string; weight: string; port: string; target: string }; caa: { flags: string; tag: string; value: string } }

function initial(record: DnsRecord | null, relative: (n: string) => string): Form {
  const d = record?.data ?? {}
  return {
    type: (record?.type as RecordType) ?? 'A', name: record ? relative(record.name) : '', content: record?.content ?? '', ttl: record?.ttl ?? 1,
    proxied: record ? record.proxied : true, priority: String(record?.priority ?? 10),
    srv: { priority: String(d.priority ?? 10), weight: String(d.weight ?? 5), port: String(d.port ?? ''), target: String(d.target ?? '') },
    caa: { flags: String(d.flags ?? 0), tag: String(d.tag ?? 'issue'), value: String(d.value ?? '') },
  }
}

function RecordDialog({ editing, zone, base, relative, onClose }: { editing: DnsRecord | 'new' | null; zone: string; base: string; relative: (n: string) => string; onClose: () => void }) {
  const record = editing && editing !== 'new' ? editing : null
  const [form, setForm] = useState<Form>(() => initial(null, relative))
  const [error, setError] = useState('')
  useEffect(() => { if (editing) { setForm(initial(record, relative)); setError('') } }, [editing]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }))
  const proxiable = PROXIABLE.includes(form.type)
  const save = useMutation({
    mutationFn: () => {
      const body: RecordInput = { type: form.type, name: form.name, content: form.content, ttl: form.ttl, proxied: proxiable && form.proxied }
      if (form.type === 'MX') body.priority = Number(form.priority)
      if (form.type === 'SRV') body.srv = { priority: Number(form.srv.priority), weight: Number(form.srv.weight), port: Number(form.srv.port), target: form.srv.target }
      if (form.type === 'CAA') body.caa = { flags: Number(form.caa.flags), tag: form.caa.tag as 'issue', value: form.caa.value }
      return record ? request(`${base}/${record.id}`, 'PATCH', body) : request(base, 'POST', body)
    },
    onSuccess: () => { toast.success(record ? 'Record diubah.' : 'Record dibuat.'); onClose() },
    onError: (e) => setError(e.message),
  })
  const submit = (event: FormEvent) => { event.preventDefault(); setError(''); save.mutate() }
  const label = { A: 'Alamat IPv4', AAAA: 'Alamat IPv6', CNAME: 'Target', TXT: 'Isi teks', MX: 'Mail server', NS: 'Nameserver', SRV: '', CAA: '' }[form.type]
  const ttlOptions = [1, 300, 3600, 86400].concat([1, 300, 3600, 86400].includes(form.ttl) ? [] : [form.ttl])

  return <Dialog open={editing !== null} onOpenChange={(open) => { if (!open && !save.isPending) onClose() }}>
    <DialogContent className="sm:max-w-lg">
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader><DialogTitle>{record ? 'Ubah record' : 'Tambah record'}</DialogTitle><DialogDescription>Disimpan langsung ke Cloudflare.</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
          <div className="space-y-2"><Label htmlFor="r-type">Tipe</Label>
            <Select value={form.type} disabled={!!record} onValueChange={(v) => set('type', v as RecordType)}>
              <SelectTrigger id="r-type" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{RECORD_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="space-y-2"><Label htmlFor="r-name">Nama</Label>
            <div className="flex items-center gap-1"><Input id="r-name" value={form.name} placeholder="@ atau subdomain" onChange={(e) => set('name', e.target.value)} /><span className="shrink-0 text-sm text-muted-foreground">.{zone}</span></div></div>
        </div>
        {form.type === 'SRV' ? <div className="grid grid-cols-3 gap-3">
          {(['priority', 'weight', 'port'] as const).map((k) => <div key={k} className="space-y-2"><Label htmlFor={`srv-${k}`}>{{ priority: 'Prioritas', weight: 'Bobot', port: 'Port' }[k]}</Label><Input id={`srv-${k}`} inputMode="numeric" value={form.srv[k]} onChange={(e) => set('srv', { ...form.srv, [k]: e.target.value })} /></div>)}
          <div className="col-span-3 space-y-2"><Label htmlFor="srv-target">Target</Label><Input id="srv-target" className="font-mono" value={form.srv.target} onChange={(e) => set('srv', { ...form.srv, target: e.target.value })} /></div>
        </div> : form.type === 'CAA' ? <div className="grid grid-cols-[5rem_8rem_1fr] gap-3">
          <div className="space-y-2"><Label htmlFor="caa-flags">Flags</Label><Input id="caa-flags" inputMode="numeric" value={form.caa.flags} onChange={(e) => set('caa', { ...form.caa, flags: e.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="caa-tag">Tag</Label>
            <Select value={form.caa.tag} onValueChange={(v) => set('caa', { ...form.caa, tag: v })}>
              <SelectTrigger id="caa-tag" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="issue">issue</SelectItem><SelectItem value="issuewild">issuewild</SelectItem><SelectItem value="iodef">iodef</SelectItem></SelectContent>
            </Select></div>
          <div className="space-y-2"><Label htmlFor="caa-value">Nilai</Label><Input id="caa-value" className="font-mono" value={form.caa.value} placeholder="letsencrypt.org" onChange={(e) => set('caa', { ...form.caa, value: e.target.value })} /></div>
        </div> : <div className={form.type === 'MX' ? 'grid grid-cols-[6rem_1fr] gap-3' : ''}>
          {form.type === 'MX' && <div className="space-y-2"><Label htmlFor="r-prio">Prioritas</Label><Input id="r-prio" inputMode="numeric" value={form.priority} onChange={(e) => set('priority', e.target.value)} /></div>}
          <div className="space-y-2"><Label htmlFor="r-content">{label}</Label><Input id="r-content" className="font-mono" value={form.content} onChange={(e) => set('content', e.target.value)} /></div>
        </div>}
        <div className="flex flex-wrap items-center gap-6">
          {proxiable && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={form.proxied} onChange={(e) => set('proxied', e.target.checked)} />Proxied (awan oranye)</label>}
          <div className="flex items-center gap-2"><Label htmlFor="r-ttl">TTL</Label>
            <Select value={String(proxiable && form.proxied ? 1 : form.ttl)} disabled={proxiable && form.proxied} onValueChange={(v) => set('ttl', Number(v))}>
              <SelectTrigger id="r-ttl" size="sm" className="w-32"><SelectValue /></SelectTrigger>
              <SelectContent>{ttlOptions.map((t) => <SelectItem key={t} value={String(t)}>{ttlText(t)}</SelectItem>)}</SelectContent>
            </Select></div>
        </div>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>Batal</Button>
          <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Menyimpan…' : 'Simpan record'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
