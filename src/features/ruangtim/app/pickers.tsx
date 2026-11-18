/** @jsxImportSource react */
// Light pickers used outside the card sheet too (Quick create): kept apart from the editor so the layout stays small.
import { useState, type ReactNode } from 'react'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { PersonAvatar } from './people'

export type Person = { id: number; fullName: string }

/** A checklist of people in a popover. */
export function PeoplePicker({ people, value, onChange, trigger, title = 'Anggota' }: { people: Person[]; value: number[]; onChange: (ids: number[]) => void; trigger: ReactNode; title?: string }) {
  const [q, setQ] = useState('')
  const shown = people.filter(person => person.fullName.toLowerCase().includes(q.trim().toLowerCase()))
  return <Popover>
    <PopoverTrigger asChild>{trigger}</PopoverTrigger>
    <PopoverContent align="start" className="w-64 space-y-2 p-2">
      <p className="px-1 text-xs font-medium text-muted-foreground">{title}</p>
      <Input value={q} onChange={event => setQ(event.target.value)} placeholder="Cari…" className="h-8" aria-label="Cari orang" />
      <ul className="max-h-56 overflow-y-auto">{shown.map(person => <li key={person.id}>
        <label className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-accent">
          <Checkbox checked={value.includes(person.id)} onCheckedChange={on => onChange(on ? [...value, person.id] : value.filter(id => id !== person.id))} />
          <PersonAvatar id={person.id} name={person.fullName} className="size-6" /><span className="truncate">{person.fullName}</span>
        </label>
      </li>)}</ul>
    </PopoverContent>
  </Popover>
}

