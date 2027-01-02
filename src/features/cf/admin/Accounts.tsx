/** @jsxImportSource react */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Check, ClipboardPaste, Copy, ExternalLink, Eye, KeyRound, Minus, Plus, RefreshCw, Replace, ShieldAlert, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { PERM_INFO, PERMS, TOKEN_LINK, type Account, type Token, type TokenResult } from '@/features/cf/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions, type RowAction } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { CopyButton, FilterToolbar, PermBadges, relative, SearchInput, SyncBadge, TableSkeleton } from './shared'
import { ExportTokensDialog, ImportTokensSheet } from './TokenTransfer'

function copyTokenLink() {
  navigator.clipboard.writeText(TOKEN_LINK).then(() => toast.success('Tautan pembuat token disalin'), () => toast.error('Tidak bisa menyalin. Buka tautannya lalu salin dari address bar.'))
}

/** Cloudflare names a personal account "<email>'s Account"; when the token label is that email, the name adds nothing. */
function isDefaultName(name: string, label: string) {
  return name.trim().toLowerCase() === `${label.trim()}'s account`.toLowerCase()
}

type StatusFilter = '' | 'ok' | 'attention' | 'invalid' | 'legacy'
type FlatRow = { token: Token; account: Account }

/** Tokens and the accounts they reach (docs/cf-manager/SPEC.md "Tokens and accounts"). */
export default function Accounts() {
  const { data: tokens, error } = useQuery<Token[]>({
    queryKey: ['/api/admin/cf/tokens'],
    refetchInterval: (q) => (q.state.data?.some((t) => t.accounts.some((a) => a.queued)) ? 3000 : false),
  })
  const [detailId, setDetailId] = useState<number | null>(null)
  const [editing, setEditing] = useState<Token | 'new' | null>(null)
  const [removing, setRemoving] = useState<Token | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [q, setQ] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('')
  const sync = useMutation({
    mutationFn: (account: string) => request<{ queued: number }>('/api/admin/cf/sync', 'POST', { account }),
    onSuccess: () => toast.success('Akun masuk antrean sinkron.'),
    onError: (e) => toast.error(e.message),
  })

  // Support `#token-<id>` deep-links from Overview / Workers / Analytics.
  useEffect(() => {
    if (!tokens || !location.hash) return
    const el = document.getElementById(location.hash.slice(1))
    el?.scrollIntoView({ block: 'center' })
  }, [tokens])

  const legacy = tokens?.filter((t) => t.legacy).length ?? 0
  const totalAccounts = tokens?.reduce((n, t) => n + t.accounts.length, 0) ?? 0
  const term = q.trim().toLowerCase()

  const rows = useMemo<FlatRow[]>(() => {
    const has = (...texts: string[]) => texts.some((text) => text.toLowerCase().includes(term))
    return (tokens ?? []).flatMap((t) => {
      const needsAttention = t.status === 'invalid' || t.legacy || t.accounts.some((a) => a.sync_status === 'error' || a.sync_status === 'partial' || a.perms.length < PERMS.length)
      if (statusFilter === 'ok' && (t.status !== 'ok' || needsAttention)) return []
      if (statusFilter === 'attention' && !needsAttention) return []
      if (statusFilter === 'invalid' && t.status !== 'invalid') return []
      if (statusFilter === 'legacy' && !t.legacy) return []
      const accounts = !term || has(t.label, t.last4)
        ? t.accounts
        : t.accounts.filter((a) => has(a.name, a.account_id))
      return accounts.map((account) => ({ token: t, account }))
    })
  }, [tokens, statusFilter, term])

  const detailToken = useMemo(() => (detailId !== null ? tokens?.find((t) => t.id === detailId) ?? null : null), [tokens, detailId])
  const hasFilter = !!(q || statusFilter)

  const headerMenu: RowAction[] = [
    { label: 'Ekspor TSV terenkripsi', icon: Copy, disabled: !tokens?.length, onSelect: () => setExportOpen(true) },
    { label: 'Impor massal', icon: ClipboardPaste, onSelect: () => setImportOpen(true) },
    { label: 'Buat token di Cloudflare', icon: ExternalLink, to: TOKEN_LINK, external: true },
  ]

  function copyAccountId(id: string) {
    navigator.clipboard.writeText(id).then(() => toast.success('ID akun disalin'), () => toast.error('Tidak bisa menyalin. Buka detail untuk menyalin manual.'))
  }

  return <div className="space-y-5">
    <PageHeader title="Akun & token"
      description="Satu API Token per login Cloudflare. Klik satu baris untuk melihat ID akun, rincian izin, dan aksi lainnya."
      actions={<>
        <Button onClick={() => setEditing('new')}><Plus />Tambah token</Button>
        <RowActions label="Aksi lainnya" actions={headerMenu} />
      </>} />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {legacy > 0 && <Alert className="border-warning/40 bg-warning/10"><ShieldAlert className="text-warning" /><AlertDescription>
      <span><b>{legacy} token berasal dari aplikasi lama</b> dan pernah tersimpan tanpa enkripsi. Token itu tetap berfungsi; ganti satu per satu saat sempat.</span>
    </AlertDescription></Alert>}

    {tokens && !tokens.length ? <EmptyState icon={KeyRound} title="Belum ada token" description="Buat API Token di Cloudflare lalu tempel di sini, atau impor sekaligus dari TSV."
      action={<div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" onClick={() => setImportOpen(true)}><ClipboardPaste />Impor massal</Button>
        <Button onClick={() => setEditing('new')}><Plus />Tambah token</Button>
      </div>} />
    : <>
      <FilterToolbar
        active={hasFilter}
        onReset={() => { setQ(''); setStatusFilter('') }}
        count={tokens ? (hasFilter ? `${rows.length} dari ${totalAccounts} akun` : `${tokens.length} token · ${totalAccounts} akun`) : undefined}
      >
        <SearchInput value={q} onChange={setQ} placeholder="Cari label token, nama akun, account ID, atau 4 digit terakhir…" ariaLabel="Cari token atau akun" />
        <Select value={statusFilter || 'all'} onValueChange={(v) => setStatusFilter(v === 'all' ? '' : v as StatusFilter)}>
          <SelectTrigger className="w-full sm:w-52" aria-label="Filter status token"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua status</SelectItem>
            <SelectItem value="attention">Perlu perhatian / izin kurang</SelectItem>
            <SelectItem value="ok">Sehat &amp; izin lengkap</SelectItem>
            <SelectItem value="invalid">Ditolak Cloudflare</SelectItem>
            <SelectItem value="legacy">Pernah plaintext (legacy)</SelectItem>
          </SelectContent>
        </Select>
      </FilterToolbar>

      <Card className="gap-0 py-0">
        <div className="sm:hidden">
          {!tokens && !error && <div className="divide-y">
            {Array.from({ length: 5 }, (_, i) => <div key={i} className="space-y-2 p-4"><Skeleton className="h-4 w-44" /><Skeleton className="h-3 w-32" /><Skeleton className="h-5 w-28" /></div>)}
          </div>}
          {rows.length > 0 && <ul role="list" className="divide-y">
            {rows.map(({ token: t, account: a }, index) => {
              const firstOfToken = index === 0 || rows[index - 1]!.token.id !== t.id
              const showAccountName = !isDefaultName(a.name, t.label)
              return <li key={a.account_id} id={firstOfToken ? `token-${t.id}` : undefined} className="space-y-2.5 p-4 target:bg-accent/50"
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('a, button, [role="menuitem"]')) return
                  setDetailId(t.id)
                }}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <button type="button" className="min-w-0 break-all text-left text-sm font-medium hover:underline" onClick={() => setDetailId(t.id)}>{t.label}</button>
                      <span className="font-mono text-xs text-muted-foreground">••••{t.last4}</span>
                      {t.status === 'invalid' && <Badge variant="destructive">ditolak</Badge>}
                      {t.legacy && <Badge variant="warning" title="Diimpor dari D1 aplikasi lama"><ShieldAlert />legacy</Badge>}
                    </div>
                    {showAccountName && <div className="break-all text-xs text-muted-foreground">{a.name}</div>}
                  </div>
                  <div className="-mt-1 -mr-2 shrink-0">
                    <RowActions
                      label={`Aksi untuk ${t.label}`}
                      actions={[
                        { label: 'Detail & ID akun', icon: Eye, onSelect: () => setDetailId(t.id) },
                        { label: 'Sinkronkan', icon: RefreshCw, disabled: t.status !== 'ok' || a.queued || sync.isPending, onSelect: () => sync.mutate(a.account_id) },
                        { label: 'Salin ID akun', icon: Copy, onSelect: () => copyAccountId(a.account_id) },
                        { label: 'Ganti token', icon: Replace, onSelect: () => setEditing(t) },
                      ]}
                      danger={[{ label: 'Hapus token', icon: Trash2, onSelect: () => setRemoving(t) }]}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
                  <SyncBadge account={a} invalid={t.status === 'invalid'} />
                  <span className="text-muted-foreground tabular-nums">{a.zones} domain</span>
                </div>
                <PermBadges perms={a.perms} />
              </li>
            })}
          </ul>}
          {tokens && !rows.length && <div className="space-y-2 px-4 py-10 text-center text-sm text-muted-foreground">
            <p>Tidak ada token atau akun yang cocok dengan filter saat ini.</p>
            <Button variant="outline" size="sm" onClick={() => { setQ(''); setStatusFilter('') }}>Atur ulang filter</Button>
          </div>}
        </div>
        <div className="hidden sm:block"><Table>
          <TableHeader><TableRow>
            <TableHead>Akun &amp; token</TableHead>
            <TableHead>Izin</TableHead>
            <TableHead className="text-right">Domain</TableHead>
            <TableHead>Sinkron</TableHead>
            <TableHead className="w-10"><span className="sr-only">Aksi</span></TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {!tokens && !error && <TableSkeleton columns={5} rows={6} />}
            {rows.map(({ token: t, account: a }, index) => {
              const firstOfToken = index === 0 || rows[index - 1]!.token.id !== t.id
              const showAccountName = !isDefaultName(a.name, t.label)
              return <TableRow key={a.account_id} id={firstOfToken ? `token-${t.id}` : undefined} className="cursor-pointer target:bg-accent/50"
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('a, button, [role="menuitem"]')) return
                  setDetailId(t.id)
                }}>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className="font-medium hover:underline" onClick={() => setDetailId(t.id)}>{t.label}</button>
                    <span className="font-mono text-xs text-muted-foreground">••••{t.last4}</span>
                    {t.status === 'invalid' && <Badge variant="destructive">ditolak</Badge>}
                    {t.legacy && <Badge variant="warning" title="Diimpor dari D1 aplikasi lama"><ShieldAlert />legacy</Badge>}
                  </div>
                  {showAccountName && <div className="text-xs text-muted-foreground">{a.name}</div>}
                </TableCell>
                <TableCell><PermBadges perms={a.perms} /></TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{a.zones}</TableCell>
                <TableCell><SyncBadge account={a} invalid={t.status === 'invalid'} /></TableCell>
                <TableCell className="text-right">
                  <RowActions
                    label={`Aksi untuk ${t.label}`}
                    actions={[
                      { label: 'Detail & ID akun', icon: Eye, onSelect: () => setDetailId(t.id) },
                      { label: 'Sinkronkan', icon: RefreshCw, disabled: t.status !== 'ok' || a.queued || sync.isPending, onSelect: () => sync.mutate(a.account_id) },
                      { label: 'Salin ID akun', icon: Copy, onSelect: () => copyAccountId(a.account_id) },
                      { label: 'Ganti token', icon: Replace, onSelect: () => setEditing(t) },
                    ]}
                    danger={[{ label: 'Hapus token', icon: Trash2, onSelect: () => setRemoving(t) }]}
                  />
                </TableCell>
              </TableRow>
            })}
            {tokens && !rows.length && <TableRow><TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
              <div className="space-y-2">
                <p>Tidak ada token atau akun yang cocok dengan filter saat ini.</p>
                <Button variant="outline" size="sm" onClick={() => { setQ(''); setStatusFilter('') }}>Atur ulang filter</Button>
              </div>
            </TableCell></TableRow>}
          </TableBody>
        </Table></div>
      </Card>
    </>}

    <TokenDetailSheet
      token={detailToken}
      onClose={() => setDetailId(null)}
      onSync={(accountId) => sync.mutate(accountId)}
      syncPending={sync.isPending}
      onReplace={(t) => { setDetailId(null); setEditing(t) }}
      onDelete={(t) => { setDetailId(null); setRemoving(t) }}
    />
    <TokenDialog editing={editing} onClose={() => setEditing(null)} />
    <ExportTokensDialog open={exportOpen} onOpenChange={setExportOpen} totalTokens={tokens?.length ?? 0} />
    <ImportTokensSheet open={importOpen} onOpenChange={setImportOpen} />
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus token"
      title={`Hapus token “${removing?.label ?? ''}”?`}
      description={`${removing?.accounts.length ?? 0} akun (${removing?.accounts.map((a) => a.name).join(', ')}) beserta snapshot-nya hilang dari aplikasi ini. Domain, record, dan tunnel di Cloudflare tidak tersentuh, dan log aktivitas tetap disimpan. Cabut tokennya di dashboard Cloudflare bila tidak dipakai lagi.`}
      onConfirm={async () => {
        if (!removing) return
        await request(`/api/admin/cf/tokens/${removing.id}`, 'DELETE')
        toast.success(`Token “${removing.label}” dihapus.`)
      }} />
  </div>
}

/** Detail sheet holding infrequent fields & actions: 32-char Account IDs, full permission checklist, sync error, replace/delete. */
function TokenDetailSheet({ token, onClose, onSync, syncPending, onReplace, onDelete }: {
  token: Token | null
  onClose: () => void
  onSync: (accountId: string) => void
  syncPending: boolean
  onReplace: (t: Token) => void
  onDelete: (t: Token) => void
}) {
  const last = useRef<Token | null>(null)
  if (token) last.current = token
  const shown = token ?? last.current
  return <Sheet open={token !== null} onOpenChange={(open) => { if (!open) onClose() }}>
    <SheetContent className="w-full gap-0 p-0 sm:max-w-lg">
      {shown && <>
        <SheetHeader className="border-b">
          <SheetTitle className="flex flex-wrap items-center gap-2 pr-8">
            <span>{shown.label}</span>
            <span className="font-mono text-xs font-normal text-muted-foreground">••••{shown.last4}</span>
          </SheetTitle>
          <SheetDescription>
            {shown.status === 'invalid' ? 'Ditolak Cloudflare' : 'Token aktif'}
            {shown.legacy ? ' · pernah plaintext' : ''} · diverifikasi {relative(shown.verified_at)}
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 pb-6">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => onReplace(shown)}><Replace />Ganti token</Button>
            <Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={() => onDelete(shown)}><Trash2 />Hapus token</Button>
          </div>

          {shown.accounts.map((a) => <section key={a.account_id} className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{a.name}</div>
                <div className="mt-0.5 flex items-center gap-1 font-mono text-xs text-muted-foreground">
                  <span className="select-all break-all">{a.account_id}</span>
                  <CopyButton text={a.account_id} label="Salin ID akun" successMessage="ID akun disalin" />
                </div>
              </div>
              <Button variant="outline" size="sm" disabled={shown.status !== 'ok' || a.queued || syncPending} onClick={() => onSync(a.account_id)}>
                <RefreshCw />Sinkronkan
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <SyncBadge account={a} invalid={shown.status === 'invalid'} />
              <span className="tabular-nums">{a.zones} domain</span>
            </div>
            {a.sync_error && <p className="text-xs text-destructive">{a.sync_error}</p>}

            <div className="space-y-1.5 border-t pt-3">
              <div className="text-xs font-medium text-muted-foreground">Izin token ({a.perms.length}/{PERMS.length})</div>
              <div className="flex flex-wrap gap-1.5">
                {PERMS.map((perm) => {
                  const info = PERM_INFO[perm], has = a.perms.includes(perm)
                  return <Badge key={perm} variant={has ? 'success' : 'outline'} className={has ? '' : 'text-muted-foreground'}
                    title={`${info.scope} → ${info.label}: ${info.level} · dipakai untuk ${info.usedFor}`}>
                    {has ? <Check /> : <Minus />}{info.label}
                  </Badge>
                })}
              </div>
            </div>
          </section>)}
        </div>
      </>}
    </SheetContent>
  </Sheet>
}

function TokenDialog({ editing, onClose }: { editing: Token | 'new' | null; onClose: () => void }) {
  const replacing = editing && editing !== 'new' ? editing : null
  const [label, setLabel] = useState('')
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const save = useMutation({
    mutationFn: () => replacing
      ? request<TokenResult>(`/api/admin/cf/tokens/${replacing.id}`, 'PUT', { token })
      : request<TokenResult>('/api/admin/cf/tokens', 'POST', { label, token }),
    onSuccess: ({ token: saved, skipped }) => {
      toast.success(replacing ? `Token “${saved.label}” diganti. Cabut token lama di dashboard Cloudflare.` : `Token “${saved.label}” disimpan dengan ${saved.accounts.length} akun.`)
      if (skipped.length) toast.info(`Dilewati karena sudah lewat token lain: ${skipped.map((s) => `${s.name} (${s.taken_by})`).join(', ')}.`)
      onClose()
    },
    onError: (e) => setError(e.message),
  })
  useEffect(() => { setLabel(''); setToken(''); setError('') }, [editing])

  function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    save.mutate()
  }
  return <Dialog open={editing !== null} onOpenChange={(open) => { if (!open && !save.isPending) onClose() }}>
    <DialogContent className="sm:max-w-lg">
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{replacing ? `Ganti token “${replacing.label}”` : 'Tambah token'}</DialogTitle>
          <DialogDescription>{replacing ? 'Token baru harus menjangkau akun yang sama. Token lama tidak dicabut otomatis.' : 'Tempel API Token (bukan Global API Key). Cloudflare diperiksa dulu sebelum disimpan.'}</DialogDescription>
        </DialogHeader>
        {!replacing && <div className="space-y-2"><Label htmlFor="cf-label">Label</Label><Input id="cf-label" value={label} maxLength={80} placeholder="mis. nama klien atau email login" onChange={(e) => setLabel(e.target.value)} /></div>}
        <div className="space-y-2"><Label htmlFor="cf-token">API Token</Label><Input id="cf-token" className="font-mono" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></div>
        <div className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
          <b className="text-foreground">Izin yang diminta</b>
          <ul className="mt-1 grid gap-0.5 sm:grid-cols-2">{PERMS.map((p) => <li key={p}>{PERM_INFO[p].scope} → {PERM_INFO[p].label}: <b>{PERM_INFO[p].level}</b></li>)}</ul>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <a className="inline-flex items-center gap-1 text-primary underline underline-offset-2" href={TOKEN_LINK} target="_blank" rel="noreferrer">Buat token dengan izin ini<ExternalLink className="size-3" /></a>
            <button type="button" className="inline-flex items-center gap-1 text-primary underline underline-offset-2" onClick={copyTokenLink}>Salin tautan<Copy className="size-3" /></button>
          </div>
        </div>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>Batal</Button>
          <Button type="submit" disabled={save.isPending || !token.trim() || (!replacing && !label.trim())}>{save.isPending ? 'Memeriksa ke Cloudflare…' : replacing ? 'Periksa & ganti' : 'Periksa & simpan'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
