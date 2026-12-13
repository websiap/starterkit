/** @jsxImportSource react */
// The filters the admin's lists share. Their values live in the page's address, the dates as epoch seconds.
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { dayStart, localDate } from '../app/format'
import type { FilterOptions } from '../contract'

type Extra = Record<string, string>
const dateOf = (value: string | undefined, offset = 0) => value ? localDate(new Date((Number(value) + offset) * 1000)) : ''

/** A typed year passes through 0002, 0020, and 0202: only a whole date (or an emptied field) changes the list. */
function DateInput({ label, value, min, max, onChange }: { label: string; value: string; min?: string; max?: string; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  return <Input type="date" aria-label={label} className="min-w-0 flex-1 px-2 text-sm sm:w-38 sm:flex-none" value={draft} min={min || undefined} max={max || undefined} onBlur={() => setDraft(value)}
    onChange={(event) => { const next = event.target.value; setDraft(next); if (next === '' ? !event.target.validity.badInput : next >= '2000') onChange(next) }} />
}

function Pick({ label, all, value, options, onChange }: { label: string; all: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return <Select value={value || 'all'} onValueChange={(next) => onChange(next === 'all' ? '' : next)}>
    <SelectTrigger aria-label={label} className="w-40"><SelectValue /></SelectTrigger>
    <SelectContent><SelectItem value="all">{all}</SelectItem>{options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
  </Select>
}

export function ListFilters({ extra, setExtra, withSlot = false }: { extra: Extra; setExtra: (patch: Extra) => void; withSlot?: boolean }) {
  const { data } = useQuery<FilterOptions>({ queryKey: ['/api/admin/posjaga/options'] })
  const used = ['from', 'to', 'officer', 'slot'].some((key) => extra[key])
  return <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto">
    <div className="flex w-full items-center gap-2 sm:w-auto">
      <DateInput label="Dari tanggal" value={dateOf(extra.from)} max={dateOf(extra.to, -1)} onChange={(date) => setExtra({ from: date && String(dayStart(date)) })} />
      <span className="hidden text-sm text-muted-foreground sm:inline">sampai</span>
      <DateInput label="Sampai tanggal" value={dateOf(extra.to, -1)} min={dateOf(extra.from)} onChange={(date) => setExtra({ to: date && String(dayStart(date, 1)) })} />
    </div>
    <Pick label="Petugas" all="Semua petugas" value={extra.officer ?? ''} onChange={(officer) => setExtra({ officer })} options={(data?.officers ?? []).map(({ id, name }) => ({ value: String(id), label: name }))} />
    {withSlot && <Pick label="Shift" all="Semua shift" value={extra.slot ?? ''} onChange={(slot) => setExtra({ slot })} options={(data?.slots ?? []).map(({ id, name }) => ({ value: id, label: name }))} />}
    {used && <Button variant="ghost" size="sm" onClick={() => setExtra({ from: '', to: '', officer: '', slot: '' })}><X />Hapus filter</Button>}
  </div>
}

export function ShowTabs({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return <div role="group" aria-label={label} className="flex w-fit gap-1 rounded-lg border p-1">
    {options.map((option) => <Button key={option.value} size="sm" variant={value === option.value ? 'secondary' : 'ghost'} aria-pressed={value === option.value} onClick={() => onChange(option.value)}>{option.label}</Button>)}
  </div>
}
