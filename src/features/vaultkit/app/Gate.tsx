/** @jsxImportSource react */
// The frame of the pages that work on the open vault (import, export, security): why it is not open, or the page.
import { useEffect, useRef, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import type { VaultStatus } from '@/features/vaultkit/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { useVault, type OpenVault } from './session'
import { useStatus } from './status'
import { Unlock } from './Unlock'

type Active = Extract<VaultStatus, { exists: true }>

/** Locking unmounts what `children` made, and everything it held in the clear with it. */
export function Gate({ children }: { children: (vault: OpenVault, status: Active) => ReactNode }) {
  const { status, error, load } = useStatus()
  const { vault } = useVault()
  const { pathname } = useLocation()
  if (error) return <Alert variant="destructive" role="alert"><AlertDescription className="space-y-2"><p>{error}</p><Button type="button" variant="outline" size="sm" onClick={() => void load()}><RefreshCw /> Coba lagi</Button></AlertDescription></Alert>
  if (!status) return <Skeleton className="h-64 w-full" />
  if (!status.exists) return <Alert role="note"><AlertDescription><span>Aktifkan brankas dulu di halaman <Link className="font-medium underline" to="/app">Brankas</Link>.</span></AlertDescription></Alert>
  if (status.disabled) return <Alert variant="destructive" role="alert"><AlertDescription>Brankas ini dinonaktifkan. Hubungi admin untuk mengaktifkannya lagi.</AlertDescription></Alert>
  return vault ? children(vault, status) : <Unlock next={pathname} />
}

/** The title of a step that replaced another one: focus moves here, so a screen reader and the keyboard follow. */
export function StepTitle({ children }: { children: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { title.current?.focus(); window.scrollTo(0, 0) }, [])
  return <CardTitle><h2 ref={title} tabIndex={-1} className="outline-none">{children}</h2></CardTitle>
}

/** A long list of names with reasons, scrolling in its own box. */
export function Lines({ label, lines }: { label: string; lines: { name: string; reason?: string }[] }) {
  return <ul aria-label={label} tabIndex={0} className="max-h-56 divide-y overflow-y-auto rounded-md border text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
    {lines.map(({ name, reason }, index) => <li key={index} className="px-3 py-2 break-words"><span className="font-medium">{name}</span>{reason && <span className="text-muted-foreground"> {reason}</span>}</li>)}
  </ul>
}

/** How many items there are of each type: “12 Login, 3 Catatan aman”. */
export const typeCounts = (labels: string[]) => [...labels.reduce((counts, label) => counts.set(label, (counts.get(label) ?? 0) + 1), new Map<string, number>())]
export const amount = (n: number) => n.toLocaleString('id-ID')
export const message = (error: unknown) => error instanceof Error ? error.message : 'Gagal. Coba lagi.'
