/** @jsxImportSource react */
import { useState } from 'react'
import { LogIn, Users } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { EmptyState, PageHeader } from '@/ui/page'
import { ArrivalForm, ExitForm, GuestDetail, guestLine } from './guest-forms'
import { exitOf, overnightOf } from './Home'
import { Row, Rows, SectionTitle } from './parts'
import { SyncStatus } from './Sync'
import { useOfficer } from './use-officer'

/** Guests still inside, and those this shift recorded or changed. */
export default function Guests() {
  const officer = useOfficer()
  const { view } = officer
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<{ kind: 'arrival' } | { kind: 'detail' | 'exit'; id: string } | null>(null)
  const shift = view?.shift
  const shown = (view?.guests ?? []).filter((guest) => guest.name.toLowerCase().includes(search.trim().toLowerCase()))
  const inside = shown.filter((guest) => guest.remaining > 0)
  const left = shown.filter((guest) => guest.remaining <= 0)
  const guest = open && open.kind !== 'arrival' ? view?.guests.find((item) => item.id === open.id) ?? null : null
  const list = (items: typeof shown) => <Rows>{items.map((item) => <Row key={item.id} title={item.name} detail={guestLine(item)} onOpen={() => setOpen({ kind: 'detail', id: item.id })} />)}</Rows>
  return <div className="mx-auto w-full max-w-2xl space-y-6">
    <SyncStatus live={officer} />
    <PageHeader title="Tamu" description={shift ? `${inside.reduce((sum, item) => sum + item.remaining, 0)} orang masih di dalam.` : 'Mulai shift untuk mencatat tamu.'} actions={shift && <Button className="h-11" onClick={() => setOpen({ kind: 'arrival' })}><LogIn />Tamu masuk</Button>} />
    {(view?.guests.length ?? 0) > 5 && <Input type="search" aria-label="Cari nama tamu" placeholder="Cari nama tamu" className="h-11 text-base" value={search} onChange={(event) => setSearch(event.target.value)} />}
    {view && (inside.length ? <section className="space-y-2"><SectionTitle>Masih di dalam ({inside.length})</SectionTitle>{list(inside)}</section> : <EmptyState icon={Users} title={search ? 'Tidak ada tamu dengan nama itu' : 'Tidak ada tamu di dalam'} />)}
    {left.length > 0 && <section className="space-y-2"><SectionTitle>Sudah keluar, shift ini ({left.length})</SectionTitle>{list(left)}</section>}
    {shift && open?.kind === 'arrival' && <ArrivalForm shiftId={shift.id} onClose={() => setOpen(null)} />}
    {shift && open?.kind === 'exit' && guest && <ExitForm guest={guest} save={exitOf(shift.id, guest)} onClose={() => setOpen(null)} />}
    <GuestDetail guest={open?.kind === 'detail' ? guest : null} onClose={() => setOpen(null)} {...(shift ? { onExit: (item) => setOpen({ kind: 'exit', id: item.id }), setOvernight: overnightOf(shift.id) } : {})} />
  </div>
}
