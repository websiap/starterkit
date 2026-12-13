/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { PeriodPicker } from '@/ui/PeriodPicker'
import { Button } from '@/ui/components/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { presetRange, todayIn } from '@/ui/period'
import { usePublicSettings } from '@/ui/site'
import { API } from './shared'

const ALL = '*'

/** The tag and created-date filters, kept in the page URL by the list (`useDataTable`'s `extra`). */
export function LinkFilters({ extra, setExtra }: { extra: Record<string, string>; setExtra: (patch: Record<string, string>) => void }) {
  const { data: tags = [] } = useQuery<string[]>({ queryKey: [`${API}/tags`] })
  const today = todayIn(String(usePublicSettings()['pintaslink.timezone'] || 'Asia/Jakarta'))
  const dated = !!(extra.from && extra.to)
  return <div className="flex flex-wrap items-center gap-2">
    {(tags.length > 0 || extra.tag) && <Select value={extra.tag || ALL} onValueChange={(tag) => setExtra({ tag: tag === ALL ? '' : tag })}>
      <SelectTrigger className="w-44" aria-label="Saring menurut tag"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value={ALL}>Semua tag</SelectItem>{[...new Set([...tags, ...(extra.tag ? [extra.tag] : [])])].map((tag) => <SelectItem key={tag} value={tag}>{tag}</SelectItem>)}</SelectContent>
    </Select>}
    {dated
      ? <><PeriodPicker value={{ from: extra.from!, to: extra.to! }} today={today} onChange={({ from, to }) => setExtra({ from, to })} /><Button variant="ghost" size="sm" onClick={() => setExtra({ from: '', to: '' })}>Semua tanggal</Button></>
      : <Button variant="outline" onClick={() => { const { from, to } = presetRange('this_month', today); setExtra({ from, to }) }}>Tanggal dibuat</Button>}
  </div>
}
