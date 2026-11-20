/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { accountType } from '@/features/ledger/account-types'
import { accountOption } from '@/features/ledger/app/account-picker'
import { Field } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { RequestError, request } from '@/ui/shared'
import type { InventoryAccounts } from '../contract'

/** /admin/inventory: the account adjustments and purchase return differences post against. */
export default function InventorySettings() {
  const queryClient = useQueryClient()
  const settings = useQuery<InventoryAccounts>({ queryKey: ['/api/admin/inventory/accounts'] })
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const [adjustment, setAdjustment] = useState<number | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { if (settings.data) setAdjustment(settings.data.adjustmentAccountId) }, [settings.data])

  if (settings.isPending || accounts.isPending || adjustment === undefined) return <div className="space-y-4"><Skeleton className="h-8 w-56" /><Skeleton className="h-48 w-full max-w-xl" /></div>
  if (settings.error || accounts.error || !settings.data) return <EmptyState title="Gagal memuat pengaturan persediaan." description={(settings.error ?? accounts.error)?.message} action={<Button variant="outline" onClick={() => { void settings.refetch(); void accounts.refetch() }}>Coba lagi</Button>} />

  const data = settings.data
  const list = accounts.data?.items ?? []
  const byId = (id: number | null) => list.find((account) => account.id === id) ?? null
  const search = async (query: string): Promise<ComboboxOption[]> => {
    const words = query.trim().toLowerCase()
    return list.filter((account) => account.active && account.children === 0 && ['expense', 'income'].includes(accountType(account.type)?.root ?? ''))
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
      .filter((account) => !words || `${account.code} ${account.name}`.toLowerCase().includes(words)).slice(0, 60).map(accountOption)
  }
  const chosen = byId(adjustment)
  const fallback = byId(data.adjustmentFallbackId)
  const hint = adjustment !== null ? 'Lawan dari penyesuaian stok, dan selisih retur pembelian yang menghabiskan stok.'
    : fallback ? `Belum dipilih: dipakai ${fallback.code} ${fallback.name}.` : 'Belum dipilih dan tidak ada akun bawaan. Pilih satu sebelum membuat penyesuaian stok.'

  async function save() {
    setBusy(true); setError(null)
    try {
      await request('/api/admin/inventory/accounts', 'PUT', { adjustmentAccountId: adjustment })
      await queryClient.invalidateQueries({ queryKey: ['/api/admin/inventory/accounts'] })
      toast.success('Akun persediaan disimpan.')
    } catch (problem) {
      setError(problem instanceof RequestError || problem instanceof Error ? problem.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <PageHeader title="Persediaan" description="Akun yang dipakai stok di luar akun persediaan dan harga pokok tiap barang." />
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Akun otomatis</CardTitle>
        <CardDescription>Akun persediaan dan harga pokok dipilih di tiap barang. Hanya stok yang mencatat ke akun persediaan.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save() }}>
          {error && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error}</AlertDescription></Alert>}
          <Field id="inventory-adjustment" label="Akun penyesuaian persediaan" error={undefined} hint={hint}>
            <Combobox id="inventory-adjustment" value={chosen ? accountOption(chosen) : null} clearable placeholder="Pilih akun" search={search}
              onChange={(option) => { setAdjustment(option ? Number(option.value) : null); setError(null) }} />
          </Field>
          <Button type="submit" disabled={busy || adjustment === data.adjustmentAccountId}>Simpan</Button>
        </form>
      </CardContent>
    </Card>
  </div>
}
