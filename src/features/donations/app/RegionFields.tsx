/** @jsxImportSource react */
// The structured address (INVENTORY 9.9): four optional selects fed by the cached wilayah.id proxy. Complements the
// free-text address; when the proxy is down the form still saves. A saved profile keeps code and name, so the selects
// show the saved names even while their lists fail to load.
import { useQuery } from '@tanstack/react-query'
import type { Region, RegionItem } from '@/features/donations/contract'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { request } from '@/ui/shared'
import { X } from 'lucide-react'

const LEVELS = [
  { key: 'province', label: 'Provinsi', parent: null, path: () => '/api/wilayah/provinces' },
  { key: 'regency', label: 'Kabupaten/Kota', parent: 'province', path: (code: string) => `/api/wilayah/regencies/${code}` },
  { key: 'district', label: 'Kecamatan', parent: 'regency', path: (code: string) => `/api/wilayah/districts/${code}` },
  { key: 'village', label: 'Desa/Kelurahan', parent: 'district', path: (code: string) => `/api/wilayah/villages/${code}` },
] as const

type LevelKey = (typeof LEVELS)[number]['key']

export const emptyRegion: Region = { province: null, regency: null, district: null, village: null }

/** Clears the chosen level and everything below it, keeping the levels above. */
function withoutFrom(region: Region, key: LevelKey): Region {
  const at = LEVELS.findIndex(level => level.key === key)
  return Object.fromEntries(LEVELS.map((level, index) => [level.key, index >= at ? null : region[level.key as keyof Region]])) as Region
}

function LevelSelect({ level, region, onChange }: { level: (typeof LEVELS)[number]; region: Region; onChange: (region: Region) => void }) {
  const parentCode = level.parent ? region[level.parent as keyof Region]?.code : 'root'
  const path = level.path(parentCode ?? '')
  const { data, isPending, isError } = useQuery({
    queryKey: ['/api/wilayah', path],
    queryFn: () => request<{ data: RegionItem[] }>(path),
    enabled: !!parentCode,
    staleTime: 24 * 60 * 60 * 1000, // the reference data is static; the proxy caches it server-side too
    retry: false,
  })
  const chosen = region[level.key as keyof Region]
  const items = data?.data ?? []
  return <div className="space-y-2">
    <Label htmlFor={`region-${level.key}`}>{level.label}</Label>
    <div className="flex items-center gap-1.5">
      <Select
        value={chosen?.code || undefined}
        onValueChange={code => onChange({ ...withoutFrom(region, level.key), [level.key]: { code, name: items.find(item => item.code === code)?.name ?? chosen?.name ?? code } })}
      >
        <SelectTrigger id={`region-${level.key}`} disabled={isPending} className="w-full">
          <SelectValue>{chosen?.name || (isPending ? 'Memuat…' : level.parent && !parentCode ? `Pilih ${LEVELS.find(one => one.key === level.parent)?.label.toLowerCase()} dulu` : 'Pilih…')}</SelectValue>
        </SelectTrigger>
        <SelectContent className="max-h-72">
          {items.map(item => <SelectItem key={item.code} value={item.code}>{item.name}</SelectItem>)}
        </SelectContent>
      </Select>
      {chosen && <button type="button" aria-label={`Kosongkan ${level.label}`} onClick={() => onChange(withoutFrom(region, level.key))}
        className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"><X className="size-4" /></button>}
    </div>
    {isError && <p className="text-xs text-muted-foreground">Daftar tidak bisa dimuat — tulis alamat langsung di bawah.</p>}
  </div>
}

export function RegionFields({ region, onChange }: { region: Region; onChange: (region: Region) => void }) {
  return <fieldset className="grid gap-4 sm:grid-cols-2">
    <legend className="text-sm font-medium">Wilayah administratif <span className="font-normal text-muted-foreground">(opsional)</span></legend>
    {LEVELS.map(level => <LevelSelect key={level.key} level={level} region={region} onChange={onChange} />)}
  </fieldset>
}
