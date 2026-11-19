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
import type { PurchasesAccounts } from '../contract'

/** /admin/purchases: the account purchase documents post to besides each line's own. */
export default function PurchasesSettings() {
  const queryClient = useQueryClient()
  const settings = useQuery<PurchasesAccounts>({ queryKey: ['/api/admin/purchases/accounts'] })
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const [discount, setDiscount] = useState<number | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { if (settings.data) setDiscount(settings.data.discountAccountId) }, [settings.data])

  if (settings.isPending || accounts.isPending || discount === undefined) return <div className="space-y-4"><Skeleton className="h-8 w-56" /><Skeleton className="h-48 w-full max-w-xl" /></div>
  if (settings.error || accounts.error || !settings.data) return <EmptyState title="Gagal memuat pengaturan pembelian." description={(settings.error ?? accounts.error)?.message} action={<Button variant="outline" onClick={() => { void settings.refetch(); void accounts.refetch() }}>Coba lagi</Button>} />

  const data = settings.data
  const list = accounts.data?.items ?? []
  const byId = (id: number | null) => list.find((account) => account.id === id) ?? null
  const search = async (query: string): Promise<ComboboxOption[]> => {
    const words = query.trim().toLowerCase()
    return list.filter((account) => account.active && account.children === 0 && ['expense', 'income'].includes(accountType(account.type)?.root ?? ''))
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
      .filter((account) => !words || `${account.code} ${account.name}`.toLowerCase().includes(words)).slice(0, 60).map(accountOption)
  }
  const chosen = byId(discount)
  const fallback = byId(data.discountFallbackId)
  const hint = discount !== null ? 'Diskon di tingkat dokumen (bukan diskon per baris) dicatat di sini, sebagai pengurang biaya.'
    : fallback ? `Belum dipilih: dipakai ${fallback.code} ${fallback.name}.` : 'Belum dipilih dan tidak ada akun bawaan. Pilih satu sebelum membuat tagihan dengan diskon.'

  async function save() {
    setBusy(true); setError(null)
    try {
      await request('/api/admin/purchases/accounts', 'PUT', { discountAccountId: discount })
      await queryClient.invalidateQueries({ queryKey: ['/api/admin/purchases/accounts'] })
      toast.success('Akun pembelian disimpan.')
    } catch (problem) {
      setError(problem instanceof RequestError || problem instanceof Error ? problem.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <PageHeader title="Pembelian" description="Akun yang dipakai dokumen pembelian di luar akun biaya tiap baris." />
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Akun otomatis</CardTitle>
        <CardDescription>Pajak diambil dari tarif pajak (akun PPN Masukan bila tarif belum punya akun), pembulatan dari akun Selisih Pembulatan.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save() }}>
          {error && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error}</AlertDescription></Alert>}
          <Field id="purchases-discount" label="Akun diskon pembelian" error={undefined} hint={hint}>
            <Combobox id="purchases-discount" value={chosen ? accountOption(chosen) : null} clearable placeholder="Pilih akun" search={search}
              onChange={(option) => { setDiscount(option ? Number(option.value) : null); setError(null) }} />
          </Field>
          <Button type="submit" disabled={busy || discount === data.discountAccountId}>Simpan</Button>
        </form>
      </CardContent>
    </Card>
  </div>
}
