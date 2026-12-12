/** @jsxImportSource react */
// Ramadhan & qurban: one tab each (kept in ?tab=), and their settings (tarawih screen, committee contact) below.
import { useSearchParams } from 'react-router-dom'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import QurbanTab from './Qurban'
import RamadhanTab from './Ramadhan'
import SectionForm from './SectionForm'

const TABS = [['ramadhan', 'Ramadhan'], ['qurban', 'Qurban']] as const

export default function SeasonalPage() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.some(([id]) => id === params.get('tab')) ? params.get('tab')! : 'ramadhan'
  return <div className="space-y-6">
    <div><p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground">MIZWALA</p><h1 className="text-3xl font-semibold tracking-tight">Ramadhan &amp; qurban</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Data untuk slide Ramadhan dan Qurban. Tambahkan slidenya di menu Slide; perubahan langsung terkirim ke layar.</p></div>
    <Tabs value={tab} onValueChange={value => setParams({ tab: value }, { replace: true })}>
      <TabsList>{TABS.map(([id, label]) => <TabsTrigger key={id} value={id}>{label}</TabsTrigger>)}</TabsList>
      <TabsContent value="ramadhan" className="mt-6"><RamadhanTab /></TabsContent>
      <TabsContent value="qurban" className="mt-6"><QurbanTab /></TabsContent>
    </Tabs>
    <SectionForm sectionId="musiman" />
  </div>
}
