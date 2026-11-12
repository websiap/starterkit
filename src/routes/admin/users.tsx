/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Check, Copy, KeyRound, Loader2, Plus, ShieldCheck, UserCheck, UserX } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import type { AuthUser } from '@/features/auth/contract'
import type { Business } from '@/features/ulaslink/contract'

export default function AdminUsers() {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [linkCopied, setLinkCopied] = useState(false)
  const [generatedLink, setGeneratedLink] = useState<string | null>(null)

  // Forms state
  const [createEmail, setCreateEmail] = useState('')
  const [transferBizId, setTransferBizId] = useState('')
  const [transferOwnerId, setTransferOwnerId] = useState('')

  const { data: owners = [], isLoading: loadingOwners } = useQuery<AuthUser[]>({
    queryKey: ['/api/admin/users'],
  })

  const { data: businesses = [] } = useQuery<Business[]>({
    queryKey: ['/api/businesses'],
  })

  async function handleCreateOwner(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setGeneratedLink(null)
    try {
      const res = await request<{ owner: AuthUser; link: string }>('/api/admin/users', 'POST', {
        action: 'create',
        email: createEmail,
      })
      await queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] })
      setCreateEmail('')
      setGeneratedLink(res.link)
      void navigator.clipboard.writeText(res.link)
      setLinkCopied(true)
      setTimeout(() => setLinkCopied(false), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat pemilik.')
    } finally {
      setBusy(false)
    }
  }

  async function handleReset(userId: number) {
    setBusy(true)
    setError(null)
    setGeneratedLink(null)
    try {
      const res = await request<{ link: string }>('/api/admin/users', 'POST', {
        action: 'reset',
        userId,
      })
      setGeneratedLink(res.link)
      void navigator.clipboard.writeText(res.link)
      setLinkCopied(true)
      setTimeout(() => setLinkCopied(false), 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat link reset.')
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleActive(userId: number, currentActive: boolean) {
    if (currentActive && !window.confirm('Nonaktifkan pemilik ini? Seluruh sesi aktif akan langsung dibatalkan.')) {
      return
    }
    setBusy(true)
    setError(null)
    try {
      await request('/api/admin/users', 'POST', {
        action: 'active',
        userId,
        active: !currentActive,
      })
      await queryClient.invalidateQueries({ queryKey: ['/api/admin/users'] })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status aktif.')
    } finally {
      setBusy(false)
    }
  }

  async function handleTransfer(e: FormEvent) {
    e.preventDefault()
    if (!transferBizId || !transferOwnerId) return
    if (!window.confirm('Pindahkan kepemilikan bisnis ini ke pemilik yang dipilih?')) return

    setBusy(true)
    setError(null)
    try {
      await request('/api/admin/users', 'POST', {
        action: 'transfer',
        businessId: transferBizId,
        ownerId: Number(transferOwnerId),
      })
      await queryClient.invalidateQueries({ queryKey: ['/api/businesses'] })
      alert('Kepemilikan bisnis berhasil dipindahkan!')
      setTransferBizId('')
      setTransferOwnerId('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memindahkan bisnis.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Manajemen Pemilik</h1>
        <p className="text-sm text-muted-foreground">Undang pemilik baru, reset akses, atau pindahkan bisnis.</p>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {generatedLink && (
        <Alert>
          <div className="space-y-1">
            <p className="font-semibold text-sm">Link Aktivasi / Reset Berhasil Dibuat (24 Jam):</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded bg-muted p-2 text-xs break-all font-mono">{generatedLink}</code>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void navigator.clipboard.writeText(generatedLink)
                  setLinkCopied(true)
                  setTimeout(() => setLinkCopied(false), 2000)
                }}
              >
                {linkCopied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Link otomatis disalin ke clipboard Anda.</p>
          </div>
        </Alert>
      )}

      {/* Tambah pemilik */}
      <Card>
        <CardHeader>
          <CardTitle>Tambah Pemilik Baru</CardTitle>
          <CardDescription>Kirim link aktivasi agar pemilik dapat mengatur kata sandinya sendiri.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreateOwner} className="flex flex-wrap gap-3">
            <div className="flex-1 min-w-[260px]">
              <Input
                type="email"
                placeholder="nama@toko.com"
                required
                value={createEmail}
                onChange={(e) => setCreateEmail(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Plus className="mr-2 size-4" />}
              Undang Pemilik
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Daftar pemilik */}
      <Card>
        <CardHeader>
          <CardTitle>Daftar Pemilik Terdaftar</CardTitle>
        </CardHeader>
        <CardContent>
          {loadingOwners ? (
            <p className="text-sm text-muted-foreground">Memuat data pemilik…</p>
          ) : owners.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada akun pemilik yang diundang.</p>
          ) : (
            <div className="divide-y border rounded-lg overflow-hidden">
              {owners.map((owner) => (
                <div key={owner.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-4 gap-3 bg-card">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">{owner.email}</span>
                      <Badge variant={owner.active ? 'outline' : 'destructive'}>
                        {owner.active ? 'Aktif' : 'Nonaktif'}
                      </Badge>
                      {owner.must_change_password && (
                        <Badge variant="secondary">Menunggu Aktivasi</Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">ID: #{owner.id} • Dibuat: {owner.created_at}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => void handleReset(owner.id)} disabled={busy}>
                      <KeyRound className="mr-1.5 size-3.5" /> Reset Link
                    </Button>
                    <Button
                      variant={owner.active ? 'ghost' : 'outline'}
                      size="sm"
                      onClick={() => void handleToggleActive(owner.id, owner.active)}
                      disabled={busy}
                    >
                      {owner.active ? <UserX className="mr-1.5 size-3.5 text-destructive" /> : <UserCheck className="mr-1.5 size-3.5" />}
                      {owner.active ? 'Nonaktifkan' : 'Aktifkan'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Transfer kepemilikan bisnis */}
      <Card>
        <CardHeader>
          <CardTitle>Transfer Bisnis</CardTitle>
          <CardDescription>Pindahkan akses sebuah bisnis ke akun pemilik lain.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleTransfer} className="flex flex-wrap gap-3">
            <select
              value={transferBizId}
              onChange={(e) => setTransferBizId(e.target.value)}
              className="flex-1 min-w-[200px] rounded-lg border bg-background px-3 py-2 text-sm"
              required
            >
              <option value="">-- Pilih Bisnis --</option>
              {businesses.map((biz) => (
                <option key={biz.id} value={biz.id}>
                  {biz.name} (ID: {biz.id.slice(0, 8)}…)
                </option>
              ))}
            </select>

            <select
              value={transferOwnerId}
              onChange={(e) => setTransferOwnerId(e.target.value)}
              className="flex-1 min-w-[200px] rounded-lg border bg-background px-3 py-2 text-sm"
              required
            >
              <option value="">-- Pilih Pemilik Baru --</option>
              {owners.map((owner) => (
                <option key={owner.id} value={owner.id}>
                  {owner.email} (#{owner.id})
                </option>
              ))}
            </select>

            <Button type="submit" variant="secondary" disabled={busy || !transferBizId || !transferOwnerId}>
              Transfer
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
