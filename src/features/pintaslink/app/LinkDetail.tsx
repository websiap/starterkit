/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router-dom'
import { Copy, Pencil, QrCode } from 'lucide-react'
import { toast } from 'sonner'
import type { Link } from '@/features/pintaslink/contract'
import Missing from '@/ui/Missing'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import { RequestError } from '@/ui/shared'
import { LinkSheet } from './LinkSheet'
import { QrSheet } from './QrSheet'
import { API, copy, STATE_LABELS, useBase, withoutScheme } from './shared'
import { PeriodBar, StatsView, usePeriod } from './StatsView'

export default function LinkDetail() {
  const { id } = useParams()
  const { data: link, error } = useQuery<Link>({ queryKey: [`${API}/links/${id}`] })
  const period = usePeriod()
  const base = useBase()
  const [open, setOpen] = useState<'edit' | 'qr' | null>(null)
  if (error) return error instanceof RequestError && error.status === 404 ? <Missing /> : <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!link) return <div className="space-y-4" role="status" aria-label="Memuat link"><Skeleton className="h-8 w-64" /><Skeleton className="h-40" /></div>
  return <div className="space-y-6">
    <PageHeader back={{ to: '/app/links', label: 'Semua link' }} title={<span className="break-words">{link.title}</span>}
      description={<span className="break-all">Menuju {link.destination}</span>}
      actions={<><Button variant="outline" onClick={() => setOpen('qr')}><QrCode />QR Code</Button><Button variant="outline" onClick={() => setOpen('edit')}><Pencil />Edit</Button></>} />
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="secondary" className="max-w-full" onClick={() => void copy(`${base}/${link.code}`)} aria-label="Salin link"><span className="truncate">{withoutScheme(base)}/{link.code}</span><Copy /></Button>
      {link.state !== 'active' && <Badge variant="secondary">{STATE_LABELS[link.state]}</Badge>}
      {link.tags.map((tag) => <Badge key={tag} variant="outline">{tag}</Badge>)}
    </div>
    <PeriodBar {...period} />
    <StatsView endpoint={`${API}/links/${link.id}/stats${period.query}`} />
    {open === 'edit' && <LinkSheet link={link} open onOpenChange={() => setOpen(null)} onSaved={() => { setOpen(null); toast.success('Link disimpan.') }} />}
    {open === 'qr' && <QrSheet link={link} onClose={() => setOpen(null)} />}
  </div>
}
