/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { request } from '@/ui/shared'
import type { PersonWrite } from '../../contract'
import { createTranslator, type MessageKey } from '../../shared/i18n'
import { allowsCoParent, DIRECT_ROLE_DEFAULTS, isPartnerRole, ROLE_GROUPS } from '../../shared/relationshipRoles'
import type { DirectRole, FamilyRelationship, Gender, Person } from '../../shared/types'
import { LIMITS } from '../../shared/validation'
import { biologicalParentsOf, siblingParentLinks, siblingsWithoutParent } from '../../shared/siblings'
import { FocusPersonPicker } from '../tree/FocusPersonPicker'
import { Field, reportFailure, selectClass } from './common'

const t = createTranslator('id')
const GROUP_LABELS = { common: 'Umum', parents: 'Orang tua lain', partners: 'Pasangan lain', children: 'Anak lain', siblings: 'Saudara lain' } as const

const listed = new Intl.ListFormat('id-ID')

/** What adding a brother or sister will record, in ordinary words. */
function siblingExplanation(target: Person, people: Person[], relationships: FamilyRelationship[], existingId: string | undefined): string {
  const mine = biologicalParentsOf(relationships, target.id)
  const theirs = existingId ? biologicalParentsOf(relationships, existingId) : []
  const links = siblingParentLinks(mine, theirs)
  if (!links) return mine.length
    ? 'Orang tua yang tercatat pada keduanya tidak sama, jadi mereka dihubungkan langsung sebagai saudara.'
    : `Orang tua ${target.displayName} belum dicatat, jadi keduanya dihubungkan langsung sebagai saudara. Orang tuanya bisa ditambahkan nanti.`
  const names = [...new Set([...mine, ...theirs])].map((id) => people.find((person) => person.id === id)?.displayName).filter((name): name is string => Boolean(name))
  return `Dicatat sebagai anak dari ${listed.format(names)}, orang tua yang sama dengan ${target.displayName}. Bila orang tuanya tidak sama persis, pilih Batal lalu tambahkan sebagai anak dari orang tuanya sendiri.`
}

/** The partners of `person`, for choosing the other parent of a new child. */
function partnersOf(person: Person, people: Person[], relationships: FamilyRelationship[]): Person[] {
  const byId = new Map(people.map((item) => [item.id, item]))
  return relationships.flatMap((relationship) => {
    if (relationship.kind !== 'partner') return []
    const otherId = relationship.fromPersonId === person.id ? relationship.toPersonId : relationship.toPersonId === person.id ? relationship.fromPersonId : undefined
    const other = otherId ? byId.get(otherId) : undefined
    return other ? [other] : []
  })
}

/** Adds a relative to `target`: a new person or one already in the tree, in the chosen role ("X is the target's …"). */
export function RelativeDialog({ target, people, relationships, onOpenChange, onSaved }: {
  target: Person
  people: Person[]
  relationships: FamilyRelationship[]
  onOpenChange: (open: boolean) => void
  onSaved?: (personId: string) => void
}) {
  const [role, setRole] = useState<DirectRole>('son')
  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [name, setName] = useState('')
  const [gender, setGender] = useState<Gender | ''>('')
  const [birthDate, setBirthDate] = useState('')
  const [city, setCity] = useState('')
  const [existingId, setExistingId] = useState<string>()
  const [marriageDate, setMarriageDate] = useState('')
  const [divorceDate, setDivorceDate] = useState('')
  const partners = useMemo(() => partnersOf(target, people, relationships), [target, people, relationships])
  const [coParent, setCoParent] = useState(() => (partners.length === 1 ? partners[0]!.id : ''))
  const [busy, setBusy] = useState(false)
  const [shareParent, setShareParent] = useState(true)

  const defaults = DIRECT_ROLE_DEFAULTS[role]
  const partnerRole = isPartnerRole(role)
  const former = defaults.subtype === 'formerPartner' || defaults.subtype === 'formerSpouse'
  const showCoParent = mode === 'new' && allowsCoParent(role) && partners.length > 0
  const candidates = people.filter((person) => person.id !== target.id)
  const sibling = role === 'brother' || role === 'sister'
  // A new father or mother is usually also the parent of the brothers and sisters who have none yet.
  const alsoTheirs = mode === 'new' && (role === 'father' || role === 'mother') ? siblingsWithoutParent(people, relationships, target.id, defaults.gender as 'male' | 'female') : []

  async function save() {
    if (mode === 'new' && !name.trim()) return toast.error('Isi nama.')
    if (mode === 'existing' && !existingId) return toast.error('Pilih orangnya.')
    setBusy(true)
    try {
      const dates = partnerRole ? { marriageDate: marriageDate || null, divorceDate: former ? divorceDate || null : null } : {}
      let savedId: string
      if (mode === 'new') {
        const relations = [{ ofPersonId: target.id, role, ...dates }, ...(showCoParent && coParent ? [{ ofPersonId: coParent, role }] : []), ...(shareParent ? alsoTheirs.map((person) => ({ ofPersonId: person.id, role })) : [])]
        savedId = (await request<PersonWrite>('/api/silsilah/people', 'POST', { displayName: name, gender: gender || undefined, birthDate: birthDate || null, city, relations })).person.id
      } else {
        await request('/api/silsilah/relationships', 'POST', { personId: target.id, relativeId: existingId, role, ...dates })
        savedId = existingId!
      }
      toast.success('Kerabat ditambahkan.')
      onOpenChange(false)
      onSaved?.(savedId)
    } catch (error) {
      reportFailure(error)
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!busy) onOpenChange(open) }}>
    <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Tambah kerabat</DialogTitle>
        <DialogDescription>Untuk {target.displayName}.</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!busy) void save() }}>
        <Field htmlFor="rd-role" label={`Dia adalah … dari ${target.displayName}`}>
          <select className={selectClass} id="rd-role" onChange={(event) => setRole(event.target.value as DirectRole)} value={role}>
            {ROLE_GROUPS.map((group) => <optgroup key={group.id} label={GROUP_LABELS[group.id]}>
              {group.roles.map((item) => <option key={item} value={item}>{t(item as MessageKey)}</option>)}
            </optgroup>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Orang">
          {(['new', 'existing'] as const).map((value) => <button aria-pressed={mode === value} className="rounded-md px-3 py-1.5 text-sm aria-pressed:bg-background aria-pressed:shadow-sm" key={value} onClick={() => setMode(value)} type="button">{value === 'new' ? 'Orang baru' : 'Sudah ada di silsilah'}</button>)}
        </div>
        {mode === 'new' ? <>
          <Field htmlFor="rd-name" label="Nama"><Input autoFocus id="rd-name" maxLength={LIMITS.name} onChange={(event) => setName(event.target.value)} value={name} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field htmlFor="rd-gender" label="Jenis kelamin">
              <select className={selectClass} id="rd-gender" onChange={(event) => setGender(event.target.value as Gender | '')} value={gender || defaults.gender}>
                <option value="unspecified">Tidak disebut</option><option value="female">Perempuan</option><option value="male">Laki-laki</option>
              </select>
            </Field>
            <Field htmlFor="rd-birth" label="Lahir"><Input id="rd-birth" onChange={(event) => setBirthDate(event.target.value)} type="date" value={birthDate} /></Field>
          </div>
          <Field htmlFor="rd-city" label="Kota"><Input id="rd-city" maxLength={LIMITS.address} onChange={(event) => setCity(event.target.value)} value={city} /></Field>
        </> : <div className="silsilah-tree rounded-lg"><FocusPersonPicker emptyLabel="Pilih orangnya" label="Orang" onSelect={setExistingId} people={candidates} personId={existingId} t={t} /></div>}
        {sibling ? <p className="rounded-lg bg-muted p-3 text-sm">{siblingExplanation(target, people, relationships, mode === 'existing' ? existingId : undefined)}</p> : null}
        {alsoTheirs.length ? <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
          <Checkbox checked={shareParent} className="mt-0.5" onCheckedChange={(checked) => setShareParent(checked === true)} />
          <span>Juga {role === 'father' ? 'ayah' : 'ibu'} dari {listed.format(alsoTheirs.map((person) => person.displayName))} (saudara {target.displayName})</span>
        </label> : null}
        {showCoParent ? <Field htmlFor="rd-co" hint="Anak ini ikut dicatat sebagai anak orang tersebut." label="Orang tua lainnya">
          <select className={selectClass} id="rd-co" onChange={(event) => setCoParent(event.target.value)} value={coParent}>
            <option value="">Tidak dicatat</option>
            {partners.map((partner) => <option key={partner.id} value={partner.id}>{partner.displayName}</option>)}
          </select>
        </Field> : null}
        {partnerRole ? <div className="grid grid-cols-2 gap-3">
          <Field htmlFor="rd-marriage" label="Tanggal menikah"><Input id="rd-marriage" onChange={(event) => setMarriageDate(event.target.value)} type="date" value={marriageDate} /></Field>
          {former ? <Field htmlFor="rd-divorce" label="Tanggal bercerai"><Input id="rd-divorce" onChange={(event) => setDivorceDate(event.target.value)} type="date" value={divorceDate} /></Field> : null}
        </div> : null}
        <DialogFooter>
          <Button disabled={busy} onClick={() => onOpenChange(false)} type="button" variant="outline">Batal</Button>
          <Button disabled={busy} type="submit">{busy ? 'Menyimpan…' : 'Tambah'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
