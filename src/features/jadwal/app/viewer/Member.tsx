/** @jsxImportSource react */
// The published timetable inside the app, for an account that is not an admin.
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import type { Published } from '../../contract'
import { Empty } from '../bits'
import { Viewer, choiceParams, readChoice } from './Viewer'

export function Member() {
  const { data, error, refetch } = useQuery<Published | null>({ queryKey: ['/api/jadwal'], staleTime: 60_000 }), [params, setParams] = useSearchParams()
  return <div className="space-y-5"><h1 className="text-2xl font-semibold tracking-tight">Jadwal</h1>
    {data ? <Viewer data={data} choice={readChoice(data, params)} onChoose={choice => setParams(choiceParams(choice))} /> : data === null ? <Empty>Jadwal belum diterbitkan.</Empty>
      : error ? <Empty action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>}>{error.message}</Empty> : <Skeleton className="h-72 w-full" />}</div>
}
