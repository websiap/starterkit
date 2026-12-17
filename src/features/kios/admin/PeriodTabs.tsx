/** @jsxImportSource react */
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { readPeriod, type StatPeriod } from '../stat'

/** "7 hari / 30 hari / 90 hari". */
export function PeriodTabs({ value, options, onChange }: { value: StatPeriod; options: readonly StatPeriod[]; onChange: (period: StatPeriod) => void }) {
  return <Tabs value={String(value)} onValueChange={(v) => onChange(readPeriod(v))}>
    <TabsList aria-label="Periode">{options.map((d) => <TabsTrigger key={d} value={String(d)}>{d} hari</TabsTrigger>)}</TabsList>
  </Tabs>
}
