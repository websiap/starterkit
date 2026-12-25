/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ClipboardCheck } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'

/** How many things wait for an admin, in the top bar of /admin. Read when a page opens and after a change, never by polling. */
export default function ReviewLink() {
  const { data } = useQuery<{ count: number }>({ queryKey: ['/api/admin/review/count'], staleTime: 60_000 })
  if (!data?.count) return null
  return <Button variant="ghost" size="sm" asChild><Link to="/admin/review" aria-label={`${data.count} hal perlu dicek`}><ClipboardCheck /><span className="hidden sm:inline">Perlu dicek</span><Badge variant="destructive" className="tabular-nums">{data.count}</Badge></Link></Button>
}
