/** @jsxImportSource react */
// The filters the admin's lists share. Their values live in the page's address, the dates as epoch seconds.
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { dayStart, localDate } from '../app/format'
import type { FilterOptions } from '../contract'

type Extra = Record<string, string>
const dateOf = (value: string | undefined, offset = 0) => value ? localDate(new Date((Number(value) + offset) * 1000)) : ''

function Pick({ label, all, value, options, onChange }: { label: string; all: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return <Select value={value || 'all'} onValueChange={(next) => onChange(next === 'all' ? '' : next)}>
    <SelectTrigger aria-label={label} className="w-40"><SelectValue /></SelectTrigger>
    <SelectContent><SelectItem value="all">{all}</SelectItem>{options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
  </Select>
}

export function ListFilters({ extra, setExtra, withSlot = false }: { extra: Extra; setExtra: (patch: Extra) => void; withSlot?: boolean }) {
  const { data } = useQuery<FilterOptions>({ queryKey: ['/api/admin/posjaga/options'] })
  const used = ['from', 'to', 'officer', 'slot'].some((key) => extra[key])
  return <div className="flex flex-wrap items-center gap-2">
    <div className="flex items-center gap-2">
      <Input type="date" aria-label="Dari tanggal" className="w-38" value={dateOf(extra.from)} max={dateOf(extra.to, -1) || undefined} onChange={(event) => setExtra({ from: event.target.value && String(dayStart(event.target.value)) })} />
      <span className="text-sm text-muted-foreground">sampai</span>
      <Input type="date" aria-label="Sampai tanggal" className="w-38" value={dateOf(extra.to, -1)} min={dateOf(extra.from) || undefined} onChange={(event) => setExtra({ to: event.target.value && String(dayStart(event.target.value, 1)) })} />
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
