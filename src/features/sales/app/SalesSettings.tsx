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
import type { SalesAccounts } from '../contract'

type Choice = { discount: number | null; writeOff: number | null }

/** /admin/sales: the accounts sales documents post to besides each line's own. */
export default function SalesSettings() {
  const queryClient = useQueryClient()
  const settings = useQuery<SalesAccounts>({ queryKey: ['/api/admin/sales/accounts'] })
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'] })
  const [choice, setChoice] = useState<Choice | null>(null)
  const [errors, setErrors] = useState<{ discount?: string; writeOff?: string; form?: string }>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => { if (settings.data) setChoice({ discount: settings.data.discountAccountId, writeOff: settings.data.writeOffAccountId }) }, [settings.data])

  if (settings.isPending || accounts.isPending || !choice) return <div className="space-y-4"><Skeleton className="h-8 w-56" /><Skeleton className="h-48 w-full max-w-xl" /></div>
  if (settings.error || accounts.error || !settings.data) return <EmptyState title="Gagal memuat pengaturan penjualan." description={(settings.error ?? accounts.error)?.message} action={<Button variant="outline" onClick={() => { void settings.refetch(); void accounts.refetch() }}>Coba lagi</Button>} />

  const data = settings.data
  const list = accounts.data?.items ?? []
  const byId = (id: number | null) => list.find((account) => account.id === id) ?? null
  const usable = (roots: string[]) => list.filter((account) => account.active && account.children === 0 && roots.includes(accountType(account.type)?.root ?? ''))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const searchIn = (roots: string[]) => async (query: string): Promise<ComboboxOption[]> => {
    const words = query.trim().toLowerCase()
    return usable(roots).filter((account) => !words || `${account.code} ${account.name}`.toLowerCase().includes(words)).slice(0, 60).map(accountOption)
  }
  const selected = (id: number | null) => { const account = byId(id); return account ? accountOption(account) : null }
  const fallbackName = (id: number | null) => { const account = byId(id); return account ? `${account.code} ${account.name}` : null }
  const changed = choice.discount !== data.discountAccountId || choice.writeOff !== data.writeOffAccountId

  async function save() {
    if (!choice) return
    setBusy(true); setErrors({})
    try {
      await request('/api/admin/sales/accounts', 'PUT', { discountAccountId: choice.discount, writeOffAccountId: choice.writeOff })
      await queryClient.invalidateQueries({ queryKey: ['/api/admin/sales/accounts'] })
      toast.success('Akun penjualan disimpan.')
    } catch (problem) {
      const field = problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined
      const key = field === 'discountAccountId' ? 'discount' : field === 'writeOffAccountId' ? 'writeOff' : 'form'
      setErrors({ [key]: problem instanceof Error ? problem.message : 'Gagal menyimpan.' })
    } finally { setBusy(false) }
  }

  const hint = (chosen: number | null, fallback: number | null) => chosen !== null ? undefined
    : fallback !== null ? `Belum dipilih: dipakai ${fallbackName(fallback)}.` : 'Belum dipilih dan tidak ada akun bawaan. Pilih satu sebelum membuat dokumen.'

  return <div className="space-y-6">
    <PageHeader title="Penjualan" description="Akun yang dipakai dokumen penjualan di luar akun pendapatan tiap baris." />
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Akun otomatis</CardTitle>
        <CardDescription>Pajak diambil dari tarif pajak (akun PPN Keluaran bila tarif belum punya akun), pembulatan dari akun Selisih Pembulatan.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void save() }}>
          {errors.form && <Alert variant="destructive"><AlertCircle /><AlertDescription>{errors.form}</AlertDescription></Alert>}
          <Field id="sales-discount" label="Akun diskon penjualan" error={errors.discount}
            hint={hint(choice.discount, data.discountFallbackId) ?? 'Diskon di tingkat dokumen (bukan diskon per baris) dicatat di sini, sebagai pengurang pendapatan.'}>
            <Combobox id="sales-discount" value={selected(choice.discount)} clearable invalid={!!errors.discount} placeholder="Pilih akun"
              search={searchIn(['income', 'expense'])} onChange={(option) => { setChoice({ ...choice, discount: option ? Number(option.value) : null }); setErrors({}) }} />
          </Field>
          <Field id="sales-write-off" label="Akun penghapusan piutang" error={errors.writeOff}
            hint={hint(choice.writeOff, data.writeOffFallbackId) ?? 'Bawaan saat menghapus piutang tak tertagih; bisa diganti per penghapusan.'}>
            <Combobox id="sales-write-off" value={selected(choice.writeOff)} clearable invalid={!!errors.writeOff} placeholder="Pilih akun"
              search={searchIn(['expense'])} onChange={(option) => { setChoice({ ...choice, writeOff: option ? Number(option.value) : null }); setErrors({}) }} />
          </Field>
          <Button type="submit" disabled={busy || !changed}>Simpan</Button>
        </form>
      </CardContent>
    </Card>
  </div>
}
