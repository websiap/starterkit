/** @jsxImportSource react */
import { useOutletContext, useSearchParams } from 'react-router-dom'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import type { Workspace } from '@/ui/shared'
import { FirstRun } from './FirstRun'
import { RunProvider } from './generate/run'
import { Guide } from './guide/Guide'
import { SchoolProvider, useSchoolState } from './school'

export default function Home() {
  const { user } = useOutletContext<Workspace>()
  return user.role === 'admin' ? <School /> : <div className="space-y-2"><h1 className="text-2xl font-semibold tracking-tight">Jadwal</h1><p className="text-muted-foreground">Jadwal belum diterbitkan.</p></div>
}

function School() {
  const [params, setParams] = useSearchParams(), term = Number(params.get('semester')) || null, { data, error, refetch } = useSchoolState(term)
  if (data) return data.term === null ? <FirstRun /> : <SchoolProvider key={term} term={term} state={data}><RunProvider><Guide /></RunProvider></SchoolProvider>
  if (error) return <Alert variant="destructive"><AlertDescription className="space-y-3"><p>{error.message}</p><Button variant="outline" size="sm" onClick={() => (term ? setParams({}) : void refetch())}>{term ? 'Buka semester aktif' : 'Coba lagi'}</Button></AlertDescription></Alert>
  return <div className="space-y-4" aria-label="Memuat"><Skeleton className="h-9 w-56" /><Skeleton className="h-16 w-full" /><Skeleton className="h-72 w-full" /></div>
}
