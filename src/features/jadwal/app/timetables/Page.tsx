/** @jsxImportSource react */
// "Jadwal" (SPEC 11 and 12): for an admin the published timetable, its link, the drafts, and the archive; for a member the
// published timetable itself.
import { useMemo } from 'react'
import { Columns2 } from 'lucide-react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import type { Workspace } from '@/ui/shared'
import type { DraftInfo } from '../../contract'
import { byId, draftsOf, publishedOf } from '../../data'
import { compile } from '../../rules'
import { CARD, Empty } from '../bits'
import { Terms } from '../guide/Terms'
import { SchoolPage } from '../Home'
import { useLinks } from '../links'
import { useSchool } from '../school'
import { Member } from '../viewer/Member'
import { Compare } from './Compare'
import { List } from './List'
import { usePublish } from './Publish'
import { Share } from './Share'

export default function Page() {
  const { user } = useOutletContext<Workspace>()
  return user.role === 'admin' ? <SchoolPage><Timetables /></SchoolPage> : <Member />
}

function Timetables() {
  const { state } = useSchool(), links = useLinks(), [params] = useSearchParams(), model = useMemo(() => compile(state), [state]), { ask, dialogs } = usePublish()
  const drafts = draftsOf(state), published = publishedOf(state), archive = state.drafts.filter(({ status }) => status === 'archived').sort((a, b) => b.publishedAt!.localeCompare(a.publishedAt!))
  const [one, two] = (params.get('banding') ?? '').split(',').map(id => byId(state.drafts, Number(id)))
  if (one && two && one !== two) return <Compare pair={[one, two]} model={model} />
  const [first, second] = [published, ...drafts, ...archive].filter((item): item is DraftInfo => item !== undefined)
  return <div className="space-y-8">
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2"><h1 className="text-2xl font-semibold tracking-tight">Jadwal</h1>
      <div className="ml-auto flex min-w-0 flex-wrap gap-2">{first && second && <Button asChild variant="outline"><Link to={links.timetables([first.id, second.id])}><Columns2 />Bandingkan</Link></Button>}<Terms /></div></header>
    {!first ? <Empty action={<Button asChild variant="outline"><Link to={links.step('buat')}>Buat jadwal</Link></Button>}>Belum ada jadwal. Buat dulu, lalu terbitkan di sini supaya bisa dilihat para guru.</Empty> : <>
      <section className="space-y-3" aria-label="Terbit"><h2 className="font-semibold">Terbit</h2>
        {published ? <><List items={[published]} model={model} /><div className={`${CARD} p-4`}><Share /></div></> : <Empty>Belum ada jadwal yang terbit. Terbitkan salah satu draf di bawah supaya bisa dilihat para guru.</Empty>}</section>
      {drafts.length > 0 && <section className="space-y-3" aria-label="Draf"><h2 className="font-semibold">Draf</h2><List items={drafts} model={model} onPublish={ask} /></section>}
      {archive.length > 0 && <section className="space-y-3" aria-label="Arsip"><div><h2 className="font-semibold">Arsip</h2><p className="text-sm text-muted-foreground">Jadwal yang pernah terbit, seperti saat diterbitkan.</p></div><List items={archive} model={model} /></section>}</>}
    {dialogs}
  </div>
}
