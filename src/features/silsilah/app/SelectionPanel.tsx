/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { ExternalLink, Pencil, UserRoundCheck, UserRoundPlus, X } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import type { Translator } from '../shared/i18n'
import { kinshipLabel, type KinshipLanguage } from '../shared/kinship'
import { siblingIds } from '../shared/siblings'
import type { FamilyRelationship, Person } from '../shared/types'
import { personLifeSummary } from './tree/lifeSummary'
import { PersonAvatar } from './tree/PersonAvatar'

type Relative = { person: Person; label: string }

/** The people one step from `person` (brothers and sisters through the same parents count as one step), with the kinship term from `viewer`'s side (or the plain relationship). */
function relativesOf(person: Person, people: Person[], relationships: FamilyRelationship[], viewerId: string | undefined, language: KinshipLanguage): Relative[] {
  const byId = new Map(people.map((item) => [item.id, item]))
  const direct = relationships.flatMap((relationship) => relationship.fromPersonId === person.id ? [relationship.toPersonId] : relationship.toPersonId === person.id ? [relationship.fromPersonId] : [])
  return [...new Set([...direct, ...siblingIds(relationships, person.id)])].flatMap((otherId) => {
    const other = byId.get(otherId)
    if (!other) return []
    const label = (viewerId && kinshipLabel(other.id, viewerId, people, relationships, language)) || kinshipLabel(other.id, person.id, people, relationships, language) || ''
    return [{ person: other, label }]
  })
}

export function SelectionPanel({ person, people, relationships, viewerId, language, t, canEdit, onSelect, onClose, onEdit, onAddRelative, onClaimMe }: {
  person: Person
  people: Person[]
  relationships: FamilyRelationship[]
  /** The person this account is ("Ini saya"), whose point of view the terms take. */
  viewerId?: string
  language: KinshipLanguage
  t: Translator
  canEdit: boolean
  onSelect: (id: string) => void
  onClose: () => void
  onEdit: (id: string) => void
  onAddRelative: (id: string) => void
  /** Set while this account is nobody in the tree yet. */
  onClaimMe?: () => void
}) {
  const term = viewerId && viewerId !== person.id ? kinshipLabel(person.id, viewerId, people, relationships, language) : undefined
  const life = personLifeSummary(person, 'id')
  const relatives = relativesOf(person, people, relationships, viewerId, language)
  return <aside aria-label={person.displayName} className="silsilah-panel absolute inset-x-2 bottom-2 z-20 max-h-[55%] overflow-y-auto rounded-xl border bg-card p-4 text-card-foreground shadow-lg sm:inset-x-auto sm:right-3 sm:top-3 sm:bottom-auto sm:max-h-[calc(100%-1.5rem)] sm:w-80">
    <div className="flex items-start gap-3">
      <PersonAvatar person={person} size={56} />
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-base font-semibold leading-tight">{person.displayName}</h2>
        {life ? <p className="text-sm text-muted-foreground">{life}</p> : null}
        {viewerId === person.id ? <Badge className="mt-1" variant="secondary">Ini saya</Badge> : term ? <Badge className="mt-1" variant="secondary">{term}</Badge> : null}
      </div>
      <Button aria-label="Tutup" onClick={onClose} size="icon" variant="ghost"><X /></Button>
    </div>
    <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
      {onClaimMe ? <Button onClick={onClaimMe} size="sm" variant="outline"><UserRoundCheck />Ini saya</Button> : null}
      <Button asChild size="sm" variant="outline"><Link to={`/app/orang/${person.id}`}><ExternalLink />Profil</Link></Button>
      {canEdit ? <>
        <Button onClick={() => onEdit(person.id)} size="sm" variant="outline"><Pencil />Ubah</Button>
        <Button onClick={() => onAddRelative(person.id)} size="sm"><UserRoundPlus />Tambah kerabat</Button>
      </> : null}
    </div>
    {relatives.length ? <ul className="mt-3 space-y-1 border-t pt-3">
      {relatives.map(({ person: other, label }) => <li key={other.id}>
        <button className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted" onClick={() => onSelect(other.id)} type="button">
          <span className="min-w-0 truncate">{other.displayName}</span>
          {label ? <span className="shrink-0 text-xs text-muted-foreground">{label}</span> : null}
        </button>
      </li>)}
    </ul> : null}
  </aside>
}
