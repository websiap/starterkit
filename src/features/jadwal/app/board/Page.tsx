/** @jsxImportSource react */
// "Papan" (SPEC 10): one draft to look at and to finish by hand. The address keeps the draft and the view.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import type { Draft, DraftInfo } from '../../contract'
import { byId, draftsOf } from '../../data'
import { Empty } from '../bits'
import { SchoolPage } from '../Home'
import { useLinks } from '../links'
import { draftKey, useSchool } from '../school'
import { Board } from './Board'

export default function Page() { return <SchoolPage><Drafts /></SchoolPage> }

function Drafts() {
  const { state } = useSchool(), [params] = useSearchParams(), links = useLinks(), drafts = draftsOf(state), info = byId(drafts, Number(params.get('draf'))) ?? drafts[0]
  if (info) return <Opened key={info.id} info={info} />
  return <><h1 className="mb-4 text-2xl font-semibold tracking-tight">Papan</h1><Empty action={<Button asChild variant="outline"><Link to={links.step('buat')}>Buat jadwal</Link></Button>}>Belum ada draf. Buat jadwal dulu, baru hasilnya bisa diatur di sini.</Empty></>
}

/**
 * Reads the draft once: after that the board has the newest version, until it is asked to read it again
 * (then under a revision that no draft has, so nothing kept answers).
 */
function Opened({ info }: { info: DraftInfo }) {
  const { refresh } = useSchool(), [first, setFirst] = useState({ id: info.id, revision: info.revision })
  const { data, error, refetch } = useQuery<Draft>({ queryKey: draftKey(first), staleTime: Infinity })
  if (data) return <Board key={first.revision} info={info} first={data} reload={async () => { await refresh(); setFirst(now => ({ ...now, revision: Math.min(0, now.revision) - 1 })) }} />
  if (error) return <Alert variant="destructive"><AlertDescription className="space-y-3"><p>{error.message}</p><Button variant="outline" size="sm" onClick={() => void refetch()}>Coba lagi</Button></AlertDescription></Alert>
  return <div className="space-y-4" aria-label="Memuat"><Skeleton className="h-9 w-full" /><Skeleton className="h-96 w-full" /></div>
}
