/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { Link, NavLink, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Circle } from 'lucide-react'
import type { Merchant } from '@/features/gb/merchants/contract'
import { setupReady, type GobizSetup } from '@/features/gb/gobiz/contract'
import Missing from '@/ui/Missing'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import { readiness } from './readiness'

const TABS = [
  { path: '', label: 'Umum' },
  { path: '/invoices', label: 'Tagihan' },
  { path: '/callbacks', label: 'Callback' },
]

/** Header, setup checklist, and tabs shared by every page of one merchant. */
export function MerchantFrame({ children }: { children: (merchant: Merchant) => ReactNode }) {
  const { id = '' } = useParams()
  const { data: merchant, error } = useQuery<Merchant>({ queryKey: [`/api/admin/merchants/${id}`] })
  const { data: setup } = useQuery<GobizSetup>({ queryKey: ['/api/admin/gobiz'] })
  if (error) return error.message === 'Merchant tidak ditemukan.' ? <Missing /> : <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!merchant) return <p role="status" className="text-sm text-muted-foreground">Memuat merchant…</p>
  const base = `/admin/merchants/${merchant.id}`
  const steps = readiness(merchant, setupReady(setup))

  return <div className="space-y-6">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 space-y-1">
        <p className="text-xs font-semibold tracking-widest text-muted-foreground">MERCHANT / <span className="font-mono normal-case">{merchant.id}</span></p>
        <div className="flex flex-wrap items-center gap-2"><h1 className="truncate text-3xl font-semibold tracking-tight">{merchant.name}</h1>{!merchant.active && <Badge variant="secondary">Nonaktif</Badge>}</div>
      </div>
      <Button variant="ghost" asChild><Link to="/admin/merchants">← Semua merchant</Link></Button>
    </div>

    {steps.some((step) => !step.done) && <ol className="grid gap-2 rounded-xl border bg-muted/30 p-4 text-sm sm:grid-cols-3" aria-label="Langkah persiapan">
      {steps.map((step) => <li key={step.label}><Link to={step.to} className={cn('flex items-center gap-2', step.done ? 'text-muted-foreground' : 'font-medium hover:text-primary')}>
        {step.done ? <CheckCircle2 className="size-4 text-primary" /> : <Circle className="size-4" />}{step.label}
      </Link></li>)}
    </ol>}

    <nav className="flex gap-1 overflow-x-auto border-b" aria-label="Bagian merchant">
      {TABS.map((tab) => <NavLink key={tab.path} to={base + tab.path} end className={({ isActive }) => cn('-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors', isActive ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>{tab.label}</NavLink>)}
    </nav>
    {children(merchant)}
  </div>
}
