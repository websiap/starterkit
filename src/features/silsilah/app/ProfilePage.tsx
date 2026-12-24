/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Network, Pencil } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { PageHeader } from '@/ui/page'
import { RequestError, request } from '@/ui/shared'
import type { PersonDetail } from '../contract'
import { createTranslator, type MessageKey } from '../shared/i18n'
import { roleForRelationship } from '../shared/relationshipRoles'
import { siblingIds } from '../shared/siblings'
import type { FamilyRelationship, Person } from '../shared/types'
import { useAccess, useTree } from './api'
import { dateText } from './dateText'
import { OfflineNotice } from './OfflineNotice'
import { useOnline } from './offline'
import { PersonEditor } from './edit/PersonEditor'
import { RelationshipDialog } from './edit/RelationshipDialog'
import { personLifeSummary } from './tree/lifeSummary'

const t = createTranslator('id')
const GENDERS = { female: 'Perempuan', male: 'Laki-laki', unspecified: 'Tidak disebut' } as const
const ACTIONS = { create: 'Menambah', update: 'Mengubah', delete: 'Menghapus', import: 'Mengimpor' } as const
const when = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => children ? <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-sm">{children}</dd></div> : null

export default function ProfilePage() {
  const { id = '' } = useParams()
  const detail = useQuery({ queryKey: [`/api/silsilah/people/${id}`], queryFn: () => request<PersonDetail>(`/api/silsilah/people/${id}`) })
  const { people, relationships: allRelationships } = useTree()
  const online = useOnline()
  const canEdit = (useAccess().data?.me.canEdit ?? false) && online
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [relationship, setRelationship] = useState<FamilyRelationship>()

  if (detail.isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-48 w-full" /></div>
  if (detail.error) {
    const missing = detail.error instanceof RequestError && detail.error.status === 404
    return <div className="space-y-4"><PageHeader back={{ to: '/app/orang', label: 'Orang' }} title={missing ? 'Orang tidak ditemukan' : 'Gagal memuat'} description={missing ? 'Orang ini sudah dihapus atau tautannya salah.' : detail.error.message} /></div>
  }
  const { person, relationships, changes } = detail.data!
  const byId = new Map<string, Person>(people.map((item) => [item.id, item]))
  const life = personLifeSummary(person, 'id')
  // Brothers and sisters known through their parents have no link of their own to list or edit.
  const linked = new Set(relationships.flatMap((item) => [item.fromPersonId, item.toPersonId]))
  const throughParents = [...siblingIds(allRelationships, person.id)].filter((other) => !linked.has(other)).flatMap((other) => byId.get(other) ?? [])
  const address = [person.addressLine, person.city, person.province, person.country, person.postalCode].filter(Boolean).join(', ')

  return <div className="space-y-6">
    <OfflineNotice />
    <PageHeader back={{ to: '/app/orang', label: 'Orang' }} title={person.displayName} description={life}
      actions={<>
        {canEdit ? <Button onClick={() => setEditing(true)}><Pencil />Ubah</Button> : null}
        <Button asChild variant="outline"><Link to={`/app?orang=${person.id}`}><Network />Lihat di pohon</Link></Button>
      </>} />
    <PersonEditor onDeleted={() => navigate('/app/orang')} onOpenChange={setEditing} open={editing} personId={person.id} />
    {relationship ? <RelationshipDialog names={`${person.displayName} dan ${byId.get(relationship.fromPersonId === person.id ? relationship.toPersonId : relationship.fromPersonId)?.displayName ?? ''}`} onOpenChange={(open) => { if (!open) setRelationship(undefined) }} relationship={relationship} /> : null}
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>Data diri</CardTitle></CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4">
            <Field label="Jenis kelamin">{GENDERS[person.gender]}</Field>
            <Field label="Status"><Badge variant={person.isDeceased ? 'secondary' : 'default'}>{person.isDeceased ? 'Wafat' : 'Hidup'}</Badge></Field>
            <Field label="Lahir">{person.birthDate ? dateText(person.birthDate, person.birthDatePrecision) : null}</Field>
            <Field label="Wafat">{person.deathDate ? dateText(person.deathDate) : null}</Field>
            <Field label="Urutan lahir">{person.birthOrderOverride}</Field>
            <Field label="Alamat">{address}</Field>
          </dl>
          {person.notes ? <p className="mt-4 whitespace-pre-wrap border-t pt-4 text-sm">{person.notes}</p> : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Hubungan</CardTitle></CardHeader>
        <CardContent>
          {relationships.length === 0 && throughParents.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada hubungan.</p> : <ul className="space-y-2">
            {relationships.map((relationship) => {
              const other = byId.get(relationship.fromPersonId === person.id ? relationship.toPersonId : relationship.fromPersonId)
              if (!other) return null
              const dates = [relationship.marriageDate && `menikah ${dateText(relationship.marriageDate)}`, relationship.divorceDate && `bercerai ${dateText(relationship.divorceDate)}`].filter(Boolean).join(', ')
              return <li className="flex items-baseline justify-between gap-3 text-sm" key={relationship.id}>
                <Link className="font-medium hover:text-primary hover:underline" to={`/app/orang/${other.id}`}>{other.displayName}</Link>
                <span className="flex items-baseline gap-2 text-right text-muted-foreground">{t(roleForRelationship(relationship, person.id, other) as MessageKey)}{dates ? ` · ${dates}` : ''}{canEdit ? <button aria-label={`Ubah hubungan dengan ${other.displayName}`} className="text-foreground hover:text-primary" onClick={() => setRelationship(relationship)} type="button"><Pencil className="size-3.5" /></button> : null}</span>
              </li>
            })}
            {throughParents.map((other) => <li className="flex items-baseline justify-between gap-3 text-sm" key={other.id}>
              <Link className="font-medium hover:text-primary hover:underline" to={`/app/orang/${other.id}`}>{other.displayName}</Link>
              <span className="text-right text-muted-foreground">{other.gender === 'female' ? 'Saudara perempuan' : other.gender === 'male' ? 'Saudara laki-laki' : 'Saudara'}</span>
            </li>)}
          </ul>}
        </CardContent>
      </Card>
    </div>
    <Card>
      <CardHeader><CardTitle>Riwayat</CardTitle></CardHeader>
      <CardContent>
        {changes.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada riwayat.</p> : <ul className="space-y-2">
          {changes.map((change) => <li className="flex flex-wrap justify-between gap-x-4 text-sm" key={change.id}>
            <span>{change.summary || `${ACTIONS[change.action]} data.`}</span>
            <span className="text-muted-foreground">{change.userName} · {when.format(new Date(change.at))}</span>
          </li>)}
        </ul>}
      </CardContent>
    </Card>
  </div>
}
