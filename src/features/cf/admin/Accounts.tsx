/** @jsxImportSource react */
import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Copy, ExternalLink, KeyRound, Plus, RefreshCw, Replace, Search, ShieldAlert, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { PERM_INFO, PERMS, TOKEN_LINK, type Token, type TokenResult } from '@/features/cf/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { PermBadges, relative, SyncBadge } from './shared'

function copyTokenLink() {
  navigator.clipboard.writeText(TOKEN_LINK).then(() => toast.success('Tautan pembuat token disalin'), () => toast.error('Tidak bisa menyalin. Buka tautannya lalu salin dari address bar.'))
}

/** Tokens and the accounts they reach (docs/cf-manager/SPEC.md "Tokens and accounts"). */
export default function Accounts() {
  const { data: tokens, error } = useQuery<Token[]>({
    queryKey: ['/api/admin/cf/tokens'],
    refetchInterval: (q) => (q.state.data?.some((t) => t.accounts.some((a) => a.queued)) ? 3000 : false),
  })
  const [editing, setEditing] = useState<Token | 'new' | null>(null)
  const [removing, setRemoving] = useState<Token | null>(null)
  const [q, setQ] = useState('')
  const sync = useMutation({
    mutationFn: (account: string) => request<{ queued: number }>('/api/admin/cf/sync', 'POST', { account }),
    onSuccess: () => toast.success('Akun masuk antrean sinkron.'),
    onError: (e) => toast.error(e.message),
  })
  useEffect(() => { if (tokens && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' }) }, [tokens])

  const legacy = tokens?.filter((t) => t.legacy).length ?? 0
  // A token whose label or last characters match shows all its accounts; otherwise only the accounts that match.
  const term = q.trim().toLowerCase()
  const has = (...texts: string[]) => texts.some((text) => text.toLowerCase().includes(term))
  const shown = (tokens ?? []).flatMap((t) => {
    if (!term || has(t.label, t.last4)) return [t]
    const accounts = t.accounts.filter((a) => has(a.name, a.account_id))
    return accounts.length ? [{ ...t, accounts }] : []
  })
  // Replacing or deleting acts on the whole token (every account), whatever the search shows.
  const full = (t: Token) => tokens?.find((x) => x.id === t.id) ?? t
  return <div className="space-y-6">
    <PageHeader title="Akun & token"
      description="Satu API Token per login Cloudflare. Akun ditemukan otomatis dari token. Token disimpan terenkripsi dan tidak pernah dikirim kembali ke browser; yang terlihat hanya 4 karakter terakhir."
      actions={<>
        <Button variant="outline" asChild><a href={TOKEN_LINK} target="_blank" rel="noreferrer"><ExternalLink />Buat token di Cloudflare</a></Button>
        <Button variant="outline" onClick={copyTokenLink}><Copy />Salin tautan token</Button>
        <Button onClick={() => setEditing('new')}><Plus />Tambah token</Button>
      </>} />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {legacy > 0 && <Alert className="border-warning/40 bg-warning/10"><ShieldAlert className="text-warning" /><AlertDescription>
      <span><b>{legacy} token berasal dari aplikasi lama</b> dan pernah tersimpan tanpa enkripsi. Token itu tetap berfungsi; ganti satu per satu saat sempat, sebaiknya dengan token baru yang memakai semua izin di bawah.</span>
    </AlertDescription></Alert>}
    {!!tokens?.length && <div className="relative max-w-md">
      <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
      <Input className="pl-8" placeholder="Cari label token, nama akun, atau account ID…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari token atau akun" />
    </div>}
    {term && !shown.length && <p className="py-8 text-center text-sm text-muted-foreground">Tidak ada token atau akun yang cocok dengan “{q.trim()}”.</p>}
    {tokens && !tokens.length && <EmptyState icon={KeyRound} title="Belum ada token" description="Buat API Token di Cloudflare dengan link di atas (izinnya sudah terisi), lalu tempel di sini."
      action={<Button onClick={() => setEditing('new')}><Plus />Tambah token</Button>} />}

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
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader><TableRow><TableHead>Akun Cloudflare</TableHead><TableHead>Izin</TableHead><TableHead>Domain</TableHead><TableHead>Sinkron</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {t.accounts.map((a) => <TableRow key={a.account_id}>
              <TableCell><div className="font-medium">{a.name}</div><div className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
                <span className="select-all break-all">{a.account_id}</span>
                <Button variant="ghost" size="icon" className="size-6 shrink-0" aria-label="Salin ID akun" onClick={() => navigator.clipboard.writeText(a.account_id).then(() => toast.success('ID akun disalin'), () => toast.error('Tidak bisa menyalin. Salin ID secara manual.'))}><Copy className="size-3" /></Button>
              </div></TableCell>
              <TableCell className="whitespace-normal"><PermBadges perms={a.perms} /></TableCell>
              <TableCell className="tabular-nums">{a.zones}</TableCell>
              <TableCell><SyncBadge account={a} invalid={t.status === 'invalid'} /></TableCell>
              <TableCell className="text-right"><Button variant="ghost" size="sm" disabled={t.status !== 'ok' || a.queued || sync.isPending} onClick={() => sync.mutate(a.account_id)}><RefreshCw />Sinkronkan</Button></TableCell>
            </TableRow>)}
          </TableBody>
        </Table>
      </div>
    </Card>)}

    <TokenDialog editing={editing} onClose={() => setEditing(null)} />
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
          <ul className="mt-1 grid gap-0.5 sm:grid-cols-2">{PERMS.map((p) => <li key={p}>{PERM_INFO[p].scope} → {PERM_INFO[p].label}: <b>{PERM_INFO[p].level}</b>{PERM_INFO[p].manual && ' (opsional, tambahkan manual)'}</li>)}</ul>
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
