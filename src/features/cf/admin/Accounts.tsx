/** @jsxImportSource react */
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ClipboardPaste, Copy, ExternalLink, KeyRound, Plus, RefreshCw, Replace, ShieldAlert, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { PERM_INFO, PERMS, TOKEN_LINK, type Token, type TokenResult } from '@/features/cf/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { CopyButton, FilterToolbar, PermBadges, relative, SearchInput, SyncBadge } from './shared'
import { ExportTokensDialog, ImportTokensSheet } from './TokenTransfer'

function copyTokenLink() {
  navigator.clipboard.writeText(TOKEN_LINK).then(() => toast.success('Tautan pembuat token disalin'), () => toast.error('Tidak bisa menyalin. Buka tautannya lalu salin dari address bar.'))
}

/** Cloudflare names a personal account "<email>'s Account"; when the token label is that email, the name adds nothing. */
function isDefaultName(name: string, label: string) {
  return name.trim().toLowerCase() === `${label.trim()}'s account`.toLowerCase()
}

type StatusFilter = '' | 'ok' | 'attention' | 'invalid' | 'legacy'

/** Tokens and the accounts they reach (docs/cf-manager/SPEC.md "Tokens and accounts"). */
export default function Accounts() {
  const { data: tokens, error } = useQuery<Token[]>({
    queryKey: ['/api/admin/cf/tokens'],
    refetchInterval: (q) => (q.state.data?.some((t) => t.accounts.some((a) => a.queued)) ? 3000 : false),
  })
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
  useEffect(() => { if (tokens && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' }) }, [tokens])

  const legacy = tokens?.filter((t) => t.legacy).length ?? 0
  const totalAccounts = tokens?.reduce((n, t) => n + t.accounts.length, 0) ?? 0
  const term = q.trim().toLowerCase()

  const shown = useMemo(() => {
    const has = (...texts: string[]) => texts.some((text) => text.toLowerCase().includes(term))
    return (tokens ?? []).flatMap((t) => {
      const needsAttention = t.status === 'invalid' || t.legacy || t.accounts.some((a) => a.sync_status === 'error' || a.sync_status === 'partial' || a.perms.length < PERMS.length)
      if (statusFilter === 'ok' && (t.status !== 'ok' || needsAttention)) return []
      if (statusFilter === 'attention' && !needsAttention) return []
      if (statusFilter === 'invalid' && t.status !== 'invalid') return []
      if (statusFilter === 'legacy' && !t.legacy) return []
      if (!term || has(t.label, t.last4)) return [t]
      const accounts = t.accounts.filter((a) => has(a.name, a.account_id))
      return accounts.length ? [{ ...t, accounts }] : []
    })
  }, [tokens, statusFilter, term])

  // Replacing or deleting acts on the whole token (every account), whatever the search shows.
  const full = (t: Token) => tokens?.find((x) => x.id === t.id) ?? t
  const hasFilter = !!(q || statusFilter)

  return <div className="space-y-5">
    <PageHeader title="Akun & token"
      description="Satu API Token per login Cloudflare. Akun ditemukan otomatis dari token. Token disimpan terenkripsi dan tidak pernah dikirim kembali ke browser; yang terlihat hanya 4 karakter terakhir."
      actions={<>
        <Button variant="outline" disabled={!tokens?.length} onClick={() => setExportOpen(true)}><Copy />Ekspor</Button>
        <Button variant="outline" onClick={() => setImportOpen(true)}><ClipboardPaste />Impor massal</Button>
        <Button onClick={() => setEditing('new')}><Plus />Tambah token</Button>
      </>} />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {legacy > 0 && <Alert className="border-warning/40 bg-warning/10"><ShieldAlert className="text-warning" /><AlertDescription>
      <span><b>{legacy} token berasal dari aplikasi lama</b> dan pernah tersimpan tanpa enkripsi. Token itu tetap berfungsi; ganti satu per satu saat sempat, sebaiknya dengan token baru yang memakai semua izin di bawah.</span>
    </AlertDescription></Alert>}

    {!tokens && !error && <div className="space-y-3">
      {[0, 1, 2].map((i) => <Card key={i} className="space-y-3 p-6"><Skeleton className="h-5 w-48" /><Skeleton className="h-4 w-full max-w-md" /></Card>)}
    </div>}

    {tokens && !tokens.length && <EmptyState icon={KeyRound} title="Belum ada token" description="Buat API Token di Cloudflare lalu tempel di sini, atau impor sekaligus dari TSV."
      action={<div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" onClick={() => setImportOpen(true)}><ClipboardPaste />Impor massal</Button>
        <Button onClick={() => setEditing('new')}><Plus />Tambah token</Button>
      </div>} />}

    {!!tokens?.length && <>
      <FilterToolbar
        active={hasFilter}
        onReset={() => { setQ(''); setStatusFilter('') }}
        count={hasFilter ? `${shown.length} dari ${tokens.length} token` : `${tokens.length} token · ${totalAccounts} akun`}
      >
        <SearchInput value={q} onChange={setQ} placeholder="Cari label token, nama akun, account ID, atau 4 digit terakhir…" ariaLabel="Cari token atau akun" />
        <Select value={statusFilter || 'all'} onValueChange={(v) => setStatusFilter(v === 'all' ? '' : v as StatusFilter)}>
          <SelectTrigger className="w-full sm:w-52" aria-label="Filter status token"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua status</SelectItem>
            <SelectItem value="attention">Perlu perhatian / izin kurang</SelectItem>
            <SelectItem value="ok">Sehat & izin lengkap</SelectItem>
            <SelectItem value="invalid">Ditolak Cloudflare</SelectItem>
            <SelectItem value="legacy">Pernah plaintext (legacy)</SelectItem>
          </SelectContent>
        </Select>
      </FilterToolbar>

      {!shown.length && <Card className="py-10 text-center text-sm text-muted-foreground">
        <div className="space-y-2">
          <p>Tidak ada token atau akun yang cocok dengan filter saat ini.</p>
          <Button variant="outline" size="sm" onClick={() => { setQ(''); setStatusFilter('') }}>Atur ulang filter</Button>
        </div>
      </Card>}

      {shown.map((t) => <Card key={t.id} id={`token-${t.id}`} className="gap-4 px-6 target:ring-2 target:ring-ring">
        <div className="flex flex-wrap items-start gap-3">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary"><KeyRound className="size-4" /></span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <b>{t.label}</b><span className="font-mono text-xs text-muted-foreground">••••{t.last4}</span>
              {t.status === 'invalid' ? <Badge variant="destructive">ditolak Cloudflare</Badge> : <Badge variant="success">aktif</Badge>}
              {t.legacy && <Badge variant="warning" title="Diimpor dari D1 aplikasi lama"><ShieldAlert />pernah plaintext</Badge>}
            </div>
            <div className="text-xs text-muted-foreground">Diverifikasi {relative(t.verified_at)}</div>
          </div>
          <div className="flex gap-1">
            <Button variant="outline" size="sm" onClick={() => setEditing(full(t))}><Replace />Ganti token</Button>
            <Button variant="ghost" size="icon" className="size-8 text-destructive" title="Hapus token" aria-label={`Hapus token ${t.label}`} onClick={() => setRemoving(full(t))}><Trash2 /></Button>
          </div>
        </div>
        {t.accounts.map((a) => <div key={a.account_id} className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t pt-4">
          <div className="min-w-0 flex-1 basis-56">
            {!isDefaultName(a.name, t.label) && <div className="font-medium">{a.name}</div>}
            <div className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
              <span className="select-all break-all">{a.account_id}</span>
              <CopyButton text={a.account_id} label="Salin ID akun" successMessage="ID akun disalin" />
            </div>
          </div>
          <div className="flex-1 basis-64"><PermBadges perms={a.perms} /></div>
          <div className="flex items-center gap-3 text-sm">
            <span className="tabular-nums">{a.zones} domain</span>
            <SyncBadge account={a} invalid={t.status === 'invalid'} />
            <Button variant="ghost" size="sm" disabled={t.status !== 'ok' || a.queued || sync.isPending} onClick={() => sync.mutate(a.account_id)}><RefreshCw />Sinkronkan</Button>
          </div>
        </div>)}
      </Card>)}
    </>}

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
