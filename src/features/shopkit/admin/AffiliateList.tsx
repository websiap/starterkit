/** @jsxImportSource react */
// Pelanggan > Afiliasi > Anggota (`/admin/affiliate/list`): list, add customer, view detail, approve/reject/stop/restart/code.
import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'
import {
  AFFILIATE_STATUS_LABELS,
  COMMISSION_ENTRY_KIND_LABELS,
  type AffiliateStatus,
  type AffiliateSummaryView,
  type CommissionBalanceView,
  type CommissionEntryView,
} from '@/features/shopkit/affiliate-contract'
import { rupiah, signedRupiah } from '@/features/shopkit/format'
import { NumberInput } from './NumberInput'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { allowed, refreshAccess } from '../access-client'
import { Field, Select } from './fields'
import { AFFILIATE_LINKS, SectionNav } from './SectionNav'

const API = '/api/admin/shopkit/affiliates'
type ListRes = { items: AffiliateSummaryView[]; total: number; page: number; pageSize: number }

export function AffiliateList() {
  const qc = useQueryClient()
  const [status, setStatus] = useState('all')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const canManage = allowed('affiliate.manage')

  const params = new URLSearchParams({ status, page: String(page), ...(q.trim() ? { q: q.trim() } : {}) })
  const { data, isLoading, error } = useQuery<ListRes>({ queryKey: [`${API}?${params}`] })
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  const reload = async () => {
    await qc.invalidateQueries({ queryKey: [] })
    await refreshAccess()
  }

  return <div className="space-y-6">
    <PageHeader
      title="Afiliasi"
      description="Anggota program afiliasi dan status keanggotaan."
      actions={canManage ? <Button onClick={() => setAdding(true)}><Plus />Jadikan Afiliasi</Button> : undefined}
    />
    <SectionNav links={AFFILIATE_LINKS} label="Afiliasi" />

    <div className="flex flex-col gap-3 sm:flex-row">
      <Input placeholder="Cari nama, email, atau kode…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} className="sm:max-w-xs" />
      <div className="sm:w-56"><Select id="aff-status" aria-label="Status afiliasi" value={status} onChange={(v) => { setStatus(v); setPage(1) }} options={[
        { value: 'all', label: 'Semua status' },
        ...(Object.entries(AFFILIATE_STATUS_LABELS) as [AffiliateStatus, string][]).map(([value, label]) => ({ value, label })),
      ]} /></div>
    </div>

    {error ? <p className="text-sm text-destructive">{error.message}</p>
      : isLoading || !data ? <div className="grid place-items-center py-12 text-muted-foreground"><Loader2 className="animate-spin" /></div>
      : data.items.length === 0 ? <EmptyState title="Belum ada anggota afiliasi" description="Pelanggan bisa mendaftar lewat /daftar-afiliasi atau ditambahkan dari sini." />
      : <>
        <ul className="divide-y rounded-xl border bg-card">
          {data.items.map((item) => <li key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold">{item.code}</span>
                <Badge variant={item.status === 'active' ? 'default' : item.status === 'stopped' || item.status === 'rejected' ? 'secondary' : 'outline'}>
                  {AFFILIATE_STATUS_LABELS[item.status]}
                </Badge>
              </div>
              <p className="wrap-anywhere text-sm font-medium">{item.customer ? `${item.customer.name} · ${item.customer.email}` : 'Akun pelanggan dihapus'}</p>
              <p className="text-xs text-muted-foreground">
                {item.payoutMethod === 'balance' ? 'Saldo toko' : `Bank ${item.bankName ?? '–'} ${item.bankNumber ?? ''}`}
                {item.agreedVersion ? ` · Syarat v${item.agreedVersion}` : ' · Belum setuju syarat'}
              </p>
            </div>
            <div className="flex shrink-0 justify-end">
              <Button variant="outline" size="sm" onClick={() => setSelectedId(item.id)}>Detail</Button>
            </div>
          </li>)}
        </ul>
        {totalPages > 1 && <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Halaman {page} dari {totalPages}</span>
          <div className="flex gap-1">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><ChevronLeft />Sebelumnya</Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Berikutnya<ChevronRight /></Button>
          </div>
        </div>}
      </>}

    {adding && <AddAffiliateDialog onClose={() => setAdding(false)} onAdded={() => { setAdding(false); void reload() }} />}
    {selectedId !== null && <AffiliateDetailDialog id={selectedId} canManage={canManage} onClose={() => setSelectedId(null)} onChanged={() => void reload()} />}
  </div>
}

function AddAffiliateDialog({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [customerCode, setCustomerCode] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true); setError('')
    try {
      await request(API, 'POST', { customerCode: customerCode.trim() })
      toast.success('Pelanggan ditambahkan. Menunggu persetujuan syarat.')
      onAdded()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Gagal menambahkan.')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Jadikan Afiliasi</DialogTitle>
        <DialogDescription>Masukkan kode pelanggan bertipe Bisa Login (contoh: C-Ab123). Pelanggan harus menyetujui syarat di /akun/afiliasi sebelum kodenya aktif.</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(e) => void submit(e)}>
        <Field id="aff-add-code" label="Kode pelanggan" error={error}>
          <Input id="aff-add-code" value={customerCode} onChange={(e) => setCustomerCode(e.target.value)} placeholder="C-XXXXX" />
        </Field>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Menambahkan…' : 'Tambahkan'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

function AffiliateDetailDialog({ id, canManage, onClose, onChanged }: { id: number; canManage: boolean; onClose: () => void; onChanged: () => void }) {
  const canPayout = allowed('affiliate.payout')
  const { data, isLoading, refetch } = useQuery<AffiliateSummaryView>({ queryKey: [`${API}/${id}`], gcTime: 0 })
  const commQuery = useQuery<{ balance: CommissionBalanceView; items: CommissionEntryView[] }>({ queryKey: [`${API}/${id}/commissions`], gcTime: 0 })
  const [reason, setReason] = useState('')
  const [newCode, setNewCode] = useState('')
  const [adjDelta, setAdjDelta] = useState<number | null>(null)
  const [adjSign, setAdjSign] = useState<'plus' | 'minus'>('plus')
  const [adjReason, setAdjReason] = useState('')
  const [adjKey, setAdjKey] = useState(() => crypto.randomUUID())
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  async function submitAdjust() {
    if (busyRef.current || !commQuery.data) return
    busyRef.current = true
    setBusy(true); setFieldErrors({})
    const raw = adjDelta ?? 0
    const delta = adjSign === 'minus' ? -Math.abs(raw) : Math.abs(raw)
    try {
      await request(`${API}/${id}/commission`, 'POST', {
        delta,
        reason: adjReason,
        seenBalance: commQuery.data.balance.total,
        idempotencyKey: adjKey,
      })
      toast.success('Komisi diperbarui.')
      setAdjDelta(null); setAdjReason(''); setAdjKey(crypto.randomUUID())
      await commQuery.refetch()
      onChanged()
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) setFieldErrors(fields)
      else setFieldErrors({ adj: failure instanceof Error ? failure.message : 'Gagal mengubah komisi.' })
      if (failure instanceof RequestError && failure.status === 409) {
        await commQuery.refetch()
        setAdjKey(crypto.randomUUID())
      }
      toast.error(fields?.delta ?? fields?.reason ?? (failure instanceof Error ? failure.message : 'Gagal mengubah komisi.'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  async function act(body: Record<string, unknown>, okMsg: string) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true); setFieldErrors({})
    try {
      await request(`${API}/${id}`, 'POST', body)
      toast.success(okMsg)
      setReason(''); setNewCode('')
      await refetch()
      onChanged()
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) setFieldErrors(fields)
      else if (body.action === 'code') setFieldErrors({ code: failure instanceof Error ? failure.message : 'Gagal mengubah kode.' })
      else if (body.action === 'reject' || body.action === 'stop') setFieldErrors({ reason: failure instanceof Error ? failure.message : 'Gagal menyimpan.' })
      const msg = fields?.reason ?? fields?.code ?? (failure instanceof Error ? failure.message : 'Gagal menyimpan perubahan.')
      toast.error(msg)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const canStop = !!data && (data.status === 'active' || data.status === 'pending_terms')
  const showReasonBox = !!data && (data.status === 'waiting' || canStop)

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="min-w-0 sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Detail Afiliasi</DialogTitle>
        <DialogDescription>{data ? `Kode ${data.code} · ${AFFILIATE_STATUS_LABELS[data.status]}` : 'Memuat…'}</DialogDescription>
      </DialogHeader>
      {isLoading || !data ? <div className="grid place-items-center py-8 text-muted-foreground"><Loader2 className="animate-spin" /></div> : <div className="min-w-0 space-y-4 text-sm">
        <div className="space-y-1 rounded-lg border p-3">
          <p className="font-medium">{data.customer ? `${data.customer.name} (${data.customer.code})` : 'Akun pelanggan dihapus'}</p>
          {data.customer && <p className="text-xs text-muted-foreground">{data.customer.email}</p>}
          <p className="text-xs text-muted-foreground">
            {data.payoutMethod === 'balance' ? 'Pencairan ke Saldo toko' : `Bank: ${data.bankName ?? '–'} ${data.bankNumber ?? '–'}${data.bankOwner ? ` a.n. ${data.bankOwner}` : ''}`}
          </p>
          {!canPayout && data.payoutMethod === 'bank' && <p className="text-xs text-muted-foreground">Nomor rekening lengkap dan nama pemilik hanya tampil untuk staf dengan izin Cairkan komisi.</p>}
          {data.reason && <p className="wrap-anywhere pt-1 text-xs">Alasan: {data.reason}</p>}
        </div>

        {commQuery.data && <div className="space-y-2 rounded-lg border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium">Komisi</p>
            <p className="text-xs text-muted-foreground tabular-nums">
              Belum cair <span className="font-semibold text-foreground">{rupiah(commQuery.data.balance.total)}</span>
              {' · '}Tertunda {rupiah(commQuery.data.balance.pending)}
            </p>
          </div>
          {canManage && <div className="space-y-2 border-t pt-2">
            <p className="text-xs font-medium">Ubah Komisi</p>
            <div className="grid gap-2 sm:grid-cols-[8rem_1fr]">
              <Select id="aff-adj-sign" aria-label="Jenis penyesuaian" value={adjSign} onChange={(v) => { setAdjSign(v === 'minus' ? 'minus' : 'plus'); setAdjKey(crypto.randomUUID()) }} options={[
                { value: 'plus', label: 'Tambah (+)' },
                { value: 'minus', label: 'Kurangi (−)' },
              ]} />
              <NumberInput id="aff-adj-delta" strict value={adjDelta} onChange={(v) => { setAdjDelta(v); setAdjKey(crypto.randomUUID()); if (fieldErrors.delta) setFieldErrors(({ delta: _, ...r }) => r) }} placeholder="Nominal (Rp)" aria-invalid={!!fieldErrors.delta || undefined} />
            </div>
            {fieldErrors.delta && <p className="text-xs text-destructive" role="alert">{fieldErrors.delta}</p>}
            <Field id="aff-adj-reason" label="Alasan" error={fieldErrors.reason ?? fieldErrors.adj} hint="5–200 karakter. Alasan ini dibaca afiliasi. Jangan tulis nama atau kontak pembeli.">
              <Textarea id="aff-adj-reason" className="field-sizing-fixed" rows={2} maxLength={200} value={adjReason} onChange={(e) => { setAdjReason(e.target.value); setAdjKey(crypto.randomUUID()); setFieldErrors(({ reason: _, adj: __, ...r }) => r) }} aria-invalid={!!(fieldErrors.reason || fieldErrors.adj) || undefined} />
            </Field>
            <Button type="button" size="sm" disabled={busy || !adjDelta} onClick={() => void submitAdjust()}>Simpan Komisi</Button>
          </div>}
          {commQuery.data.items.length > 0 && <ul className="divide-y border-t pt-1 text-xs">
            {commQuery.data.items.slice(0, 5).map((e) => <li key={e.id} className="flex items-start justify-between gap-2 py-1.5">
              <div className="min-w-0">
                <p className="wrap-anywhere font-medium">{COMMISSION_ENTRY_KIND_LABELS[e.kind]}{e.orderNumber ? ` · #${e.orderNumber}` : ''}</p>
                {e.reason && <p className="wrap-anywhere text-muted-foreground">{e.reason}</p>}
                <p className="text-muted-foreground">{e.effectiveDay}{e.actor ? ` · ${e.actor}` : ''}</p>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <p className={e.delta >= 0 ? 'font-medium text-primary' : 'font-medium text-destructive'}>{signedRupiah(e.delta)}</p>
                <p className="text-muted-foreground">Sisa {rupiah(e.after)}</p>
              </div>
            </li>)}
          </ul>}
        </div>}

        {canManage && <>
          <div className="space-y-2 rounded-lg border p-3">
            <Field id="aff-edit-code" label="Ubah kode afiliasi" error={fieldErrors.code}>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input id="aff-edit-code" value={newCode} onChange={(e) => { setNewCode(e.target.value); if (fieldErrors.code) setFieldErrors(({ code: _, ...r }) => r) }} placeholder="3–20 huruf/angka" maxLength={20} aria-invalid={!!fieldErrors.code || undefined} />
                <Button type="button" variant="outline" disabled={busy} onClick={() => void act({ action: 'code', code: newCode }, 'Kode diubah. Kode lama sudah tidak berlaku.')}>Simpan Kode</Button>
              </div>
            </Field>
          </div>

          <div className="space-y-2 rounded-lg border p-3">
            <p className="font-medium">Tindakan</p>
            {showReasonBox && <Field id="aff-action-reason" label="Alasan" error={fieldErrors.reason} hint="5–200 karakter. Terlihat oleh anggota.">
              <Textarea id="aff-action-reason" className="field-sizing-fixed" rows={2} maxLength={200} placeholder="Alasan penolakan / penghentian" value={reason} onChange={(e) => { setReason(e.target.value); if (fieldErrors.reason) setFieldErrors(({ reason: _, ...r }) => r) }} aria-invalid={!!fieldErrors.reason || undefined} />
            </Field>}
            <div className="flex flex-wrap gap-2">
              {data.status === 'waiting' && <>
                <Button disabled={busy} onClick={() => void act({ action: 'approve' }, 'Afiliasi disetujui.')}>Setujui</Button>
                <Button variant="destructive" disabled={busy} onClick={() => void act({ action: 'reject', reason }, 'Afiliasi ditolak.')}>Tolak</Button>
              </>}
              {canStop && <Button variant="destructive" disabled={busy} onClick={() => void act({ action: 'stop', reason }, 'Afiliasi dihentikan.')}>Hentikan</Button>}
              {data.status === 'stopped' && data.customer && <Button disabled={busy} onClick={() => void act({ action: 'restart' }, 'Afiliasi diaktifkan lagi.')}>Aktifkan Lagi</Button>}
            </div>
          </div>
        </>}
      </div>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Tutup</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
