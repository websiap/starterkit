/** @jsxImportSource react */
import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Store } from 'lucide-react'
import { Link, matchPath, useLocation, useRevalidator } from 'react-router-dom'
import { Badge } from '@/ui/components/badge'
import { ROLE_LABELS, type Me } from '../contract'
import { useLiveConnected, useOutletLive } from './live'
import { rememberOutlet, setMe } from './navState'
import { CashierBar, useCashierFocus, useOnCashier } from './cashier/CashierBar'

/** The outlet in the URL (`/app/resto/o/:outletId`), shown in the top bar. Never falls back to another outlet. */
export function useOutletId(): number | null {
  const { pathname } = useLocation()
  const id = matchPath({ path: '/app/resto/o/:outletId', end: false }, pathname)?.params.outletId
  return id && /^[1-9]\d{0,15}$/.test(id) ? Number(id) : null
}

export const useMe = () => useQuery<Me>({ queryKey: ['/api/resto/me'] })

export default function ActiveOutlet() {
  const outletId = useOutletId()
  const me = useMe()
  const live = useLiveConnected()
  useOutletLive(outletId)
  const known = !!me.data?.companies.some((c) => c.outlets.some((o) => o.id === outletId))
  const revalidator = useRevalidator()
  const onCashier = useOnCashier()
  useCashierFocus()
  // The sidebar shows this outlet's work; it is drawn by the area layout, which redraws on a revalidation.
  useEffect(() => {
    if (me.data) setMe(me.data)
    if (outletId !== null && known && rememberOutlet(outletId)) void revalidator.revalidate()
  }, [me.data, outletId, known])
  if (outletId === null) return null
  if (me.isPending) return <span className="text-sm text-muted-foreground" role="status">Memuat outlet…</span>
  if (me.isError) return <Badge variant="destructive" role="status">Outlet tidak dapat dimuat</Badge>
  const company = me.data.companies.find((c) => c.outlets.some((o) => o.id === outletId))
  const outlet = company?.outlets.find((o) => o.id === outletId)
  if (!company || !outlet) return <Badge variant="destructive" role="status">Outlet tidak tersedia</Badge>
  if (onCashier) return <CashierBar outlet={outlet} live={live} />
  return <div className="flex min-w-0 items-center gap-2 text-sm" role="status" aria-label={`Outlet aktif: ${outlet.name}, ${company.name}, sebagai ${ROLE_LABELS[outlet.role]}`}>
    <Store className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    <span className="hidden text-muted-foreground sm:inline">Outlet aktif</span>
    <span className="truncate font-medium">{outlet.code} · {outlet.name}</span>
    <span className="hidden truncate text-muted-foreground md:inline">{company.name}</span>
    <Badge variant="secondary">{ROLE_LABELS[outlet.role]}</Badge>
    <Link to="/app/resto" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Ganti</Link>
    <Badge variant={live ? 'outline' : 'destructive'} title={live ? 'Perubahan tampil otomatis.' : 'Koneksi langsung terputus. Data diperbarui tiap 30 detik.'}>{live ? 'Live' : 'Terputus'}</Badge>
  </div>
}
