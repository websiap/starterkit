/** @jsxImportSource react */
import type { BookingPage } from '@/features/armada/contract'
import { SHOWN } from '@/features/armada/status'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'

/** The waiting ones are the first tab, and what a list without `?tab=` shows. */
export const FIRST_TAB = 'pending'
const TABS = [...SHOWN, { value: 'all', label: 'Semua' }]

export function BookingTabs({ tab, counts, onChange }: { tab: string; counts?: BookingPage['counts']; onChange: (tab: string) => void }) {
  return <Tabs value={tab} onValueChange={onChange}>
    <TabsList className="h-10 w-full max-w-full justify-start overflow-x-auto sm:w-fit" aria-label="Status pesanan">
      {TABS.map(({ value, label }) => {
        const count = value === 'pending' || value === 'approved' ? counts?.[value] : undefined
        return <TabsTrigger key={value} value={value} className="flex-none">{label}{!!count && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}</TabsTrigger>
      })}
    </TabsList>
  </Tabs>
}
