/** @jsxImportSource react */
import { useSearchParams } from 'react-router-dom'
import { CalendarDays } from 'lucide-react'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { EmptyState, PageHeader } from '@/ui/page'

const TABS = [
  { id: 'mendatang', label: 'Mendatang', empty: 'Belum ada acara mendatang.' },
  { id: 'berakhir', label: 'Berakhir', empty: 'Belum ada acara yang berakhir.' },
  { id: 'arsip', label: 'Arsip', empty: 'Belum ada acara yang diarsipkan.' },
] as const
type Tab = (typeof TABS)[number]['id']

// The event list (SPEC: "Event list"). Cards and the create dialog come in phase 1.
export default function EventList() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((t) => t.id === params.get('tab')) ?? TABS[0]

  return <div className="space-y-6">
    <PageHeader title="Acara" description="Semua acara Anda: yang akan datang, yang sudah berakhir, dan arsip." />
    <Tabs value={tab.id} onValueChange={(value) => setParams(value === 'mendatang' ? {} : { tab: value as Tab })}>
      <TabsList>{TABS.map((t) => <TabsTrigger key={t.id} value={t.id}>{t.label}</TabsTrigger>)}</TabsList>
    </Tabs>
    <EmptyState icon={CalendarDays} title={tab.empty} description="Acara yang Anda buat akan tampil di sini." />
  </div>
}
