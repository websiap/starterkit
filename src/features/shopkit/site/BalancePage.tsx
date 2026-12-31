/** @jsxImportSource react */
// Storefront customer page (`/akun/saldo`): current balance, validity date, and paginated history (20/page).
// Private, no-store, read-only for both customer and "Login Sebagai Pelanggan" sessions.
import { useState } from 'react'
import { BALANCE_KIND_LABELS, formatBalanceDate, type StoreBalanceView } from '@/features/shopkit/balance-contract'
import { formatNumber, rupiah } from '@/features/shopkit/format'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { request } from '@/ui/shared'

const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export function BalancePage({ initial }: { initial: StoreBalanceView }) {
  const [data, setData] = useState(initial)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function goPage(nextPage: number) {
    if (loading || nextPage < 1) return
    setLoading(true); setError('')
    try {
      const next = await request<StoreBalanceView>(`/api/shopkit/balance?page=${nextPage}`)
      setData(next)
      const url = new URL(location.href)
      if (nextPage === 1) url.searchParams.delete('page')
      else url.searchParams.set('page', String(nextPage))
      history.replaceState(null, '', url.pathname + url.search)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Gagal memuat riwayat saldo.')
    } finally {
      setLoading(false)
    }
  }

  return <div className="space-y-5">
    {data.asStaff && <Alert role="status"><AlertDescription>
      Kamu sedang melihat halaman ini sebagai staf. Perubahan saldo hanya lewat halaman pelanggan di admin.
    </AlertDescription></Alert>}
    {!data.enabled && <Alert role="status"><AlertDescription>
      Fitur Saldo Pelanggan sedang dimatikan. Saldo yang sudah ada tetap tersimpan dan masa berlakunya dijeda.
    </AlertDescription></Alert>}
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}

    <section className="rounded-xl border bg-card p-5">
      <p className="text-sm text-muted-foreground">Saldo saat ini</p>
      <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{rupiah(data.amount)}</p>
      {data.amount > 0 && data.validUntil && <div className="mt-2 space-y-0.5 text-sm text-muted-foreground">
        <p>Berlaku sampai <strong className="text-foreground">{formatBalanceDate(data.validUntil)}</strong>.</p>
        <p>Saldo baru yang masuk akan memperpanjang masa berlaku.</p>
      </div>}
    </section>

    <section className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">Riwayat saldo</h2>
      {data.history.items.length === 0
        ? <p className="text-sm text-muted-foreground">Belum ada catatan saldo.</p>
        : <>
          <ul className="divide-y">
            {data.history.items.map((h) => {
              const dupReason = !!h.orderNumber && (h.reason === `Pembayaran pesanan #${h.orderNumber}` || h.reason === `Pembayaran ulang pesanan #${h.orderNumber}`)
              const displayReason = h.kind === 'point_convert'
                ? h.reason.replace(/^(?:Otomatis dari|Tukar) (\d[\d.]* poin)$/, 'Dari $1')
                : h.reason
              return <li key={h.id} className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {BALANCE_KIND_LABELS[h.kind] ?? h.kind}
                    {h.orderNumber && <> · {h.orderUrl
                      ? <a href={h.orderUrl} className="font-normal text-primary hover:underline">#{h.orderNumber}</a>
                      : <span className="font-normal text-muted-foreground">#{h.orderNumber}</span>}</>}
                  </p>
                  {displayReason && !dupReason && <p className="wrap-anywhere text-xs text-muted-foreground">{displayReason}</p>}
                  <p className="text-xs text-muted-foreground">{time.format(new Date(h.at))}</p>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <p className={h.delta > 0 ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'font-semibold text-destructive'}>
                    {h.delta > 0 ? `+${rupiah(h.delta)}` : `−${rupiah(Math.abs(h.delta))}`}
                  </p>
                  <p className="text-xs text-muted-foreground">Saldo {rupiah(h.after)}</p>
                </div>
              </li>
            })}
          </ul>
          {(data.history.page > 1 || data.history.hasMore) && <div className="flex items-center justify-between border-t pt-3 text-xs text-muted-foreground">
            <span>Halaman {formatNumber(data.history.page)}</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={loading || data.history.page <= 1} onClick={() => void goPage(data.history.page - 1)}>Sebelumnya</Button>
              <Button variant="outline" size="sm" disabled={loading || !data.history.hasMore} onClick={() => void goPage(data.history.page + 1)}>Berikutnya</Button>
            </div>
          </div>}
        </>}
    </section>
  </div>
}
