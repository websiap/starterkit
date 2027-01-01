/** @jsxImportSource react */
// Afiliasi card on admin customer detail (`/admin/customer/:code/detail`): shows status/code or `Jadikan Afiliasi`.
import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import type { CustomerType } from '@/features/shopkit/customer'
import { AFFILIATE_STATUS_LABELS, type AffiliateSummaryView } from '@/features/shopkit/affiliate-contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { request } from '@/ui/shared'
import { allowed } from '../access-client'
import { AdminLink } from './RequireAccess'

export function CustomerAffiliateCard({ code, customerType }: { code: string; customerType: CustomerType }) {
  const qc = useQueryClient()
  const key = `/api/admin/shopkit/customers/${encodeURIComponent(code)}/affiliate`
  const { data, isLoading } = useQuery<{ affiliate: AffiliateSummaryView | null }>({ queryKey: [key] })
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const canManage = allowed('affiliate.manage')
  const aff = data?.affiliate ?? null

  async function makeAffiliate() {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      await request('/api/admin/shopkit/affiliates', 'POST', { customerCode: code })
      toast.success('Pelanggan ditambahkan sebagai afiliasi. Menunggu persetujuan syarat.')
      void qc.invalidateQueries({ queryKey: [key] })
      void qc.invalidateQueries({ queryKey: ['/api/admin/shopkit/affiliates'] })
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : 'Gagal menjadikan afiliasi.')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return <section className="rounded-xl border bg-card">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
      <h2 className="font-medium">Afiliasi</h2>
      {aff && <AdminLink to={`/admin/affiliate/list?q=${encodeURIComponent(aff.code)}`} className="text-xs text-primary hover:underline">Lihat di Afiliasi</AdminLink>}
    </div>
    <div className="p-4 text-sm">
      {isLoading ? <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="size-4 animate-spin" />Memuat…</div>
        : aff ? <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono font-semibold">{aff.code}</span>
            <Badge variant={aff.status === 'active' ? 'default' : aff.status === 'rejected' || aff.status === 'stopped' ? 'secondary' : 'outline'}>
              {AFFILIATE_STATUS_LABELS[aff.status]}
            </Badge>
          </div>
          {canManage && aff.status === 'rejected' && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void makeAffiliate()}>
              {busy ? 'Menyimpan…' : 'Jadikan Afiliasi Lagi'}
            </Button>
          )}
        </div>
        : customerType !== 'login' ? <p className="text-xs text-muted-foreground">Hanya pelanggan Bisa Login yang bisa menjadi afiliasi.</p>
        : <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">Pelanggan ini belum terdaftar sebagai afiliasi.</p>
          {canManage && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void makeAffiliate()}>
              {busy ? <><Loader2 className="animate-spin" />Menyimpan…</> : 'Jadikan Afiliasi'}
            </Button>
          )}
        </div>}
    </div>
  </section>
}
