/** @jsxImportSource react */
import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { matchPath, useLocation, useRevalidator } from 'react-router-dom'
import { WifiOff } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import type { Me } from '../contract'
import { useLiveConnected, useOutletLive } from './live'
import { rememberOutlet, setMe } from './navState'
import { CashierBar, useOnCashier } from './cashier/CashierBar'

/** The outlet in the URL (`/app/resto/o/:outletId`). Never falls back to another outlet. */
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
  // The outlet and its live state (a dot) are on the switcher at the top of the sidebar; the top bar speaks up only
  // when the connection is lost, which also shows on phones, where the sidebar is hidden.
  return live ? null : <Disconnected />
}

/** `compact`: only an icon on phones, where the cashier's bar has no room for the word. */
export function Disconnected({ compact = false }: { compact?: boolean }) {
  return <Badge variant="destructive" role="status" title="Koneksi langsung terputus. Data diperbarui tiap 30 detik.">{compact && <WifiOff className="md:hidden" />}<span className={compact ? 'max-md:sr-only' : undefined}>Terputus</span></Badge>
}
