/** @jsxImportSource react */
// The drafts of the term, below step 6.
import { Link } from 'react-router-dom'
import { draftsOf, publishedOf } from '../../data'
import type { Model } from '../../rules'
import { useLinks } from '../links'
import { useSchool } from '../school'
import { List } from '../timetables/List'
import { usePublish } from '../timetables/Publish'

export function Drafts({ model }: { model: Model }) {
  const { state } = useSchool(), links = useLinks(), { ask, dialogs } = usePublish(), drafts = draftsOf(state), published = publishedOf(state)
  return <>{state.drafts.length > 0 && <section className="space-y-2 border-t pt-5" aria-label="Draf"><h3 className="font-semibold">Draf</h3>
    <p className="text-sm text-muted-foreground">Setiap kali membuat jadwal, hasilnya disimpan di sini. {published && `${published.name} sudah terbit. `}<Link className="text-primary underline underline-offset-2" to={links.timetables()}>Bandingkan atau bagikan di halaman Jadwal</Link></p>
    {drafts.length > 0 && <List items={drafts} model={model} onPublish={ask} />}</section>}{dialogs}</>
}
