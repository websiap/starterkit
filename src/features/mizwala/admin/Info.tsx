/** @jsxImportSource react */
// Info masjid: officers, cash books, kajian, and quotes, one tab each (the tab is kept in ?tab=).
import { useSearchParams } from 'react-router-dom'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import FinanceTab from './Finance'
import KajianTab from './KajianTab'
import OfficersTab from './Officers'
import QuotesTab from './Quotes'

const TABS = [['petugas', 'Petugas'], ['kas', 'Kas'], ['kajian', 'Kajian'], ['kutipan', 'Kutipan']] as const

export default function InfoPage() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.some(([id]) => id === params.get('tab')) ? params.get('tab')! : 'petugas'
  return <div className="space-y-6">
    <div><p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground">MIZWALA</p><h1 className="text-3xl font-semibold tracking-tight">Info masjid</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Data untuk slide dan teks berjalan. Tambahkan slidenya di menu Slide; perubahan langsung terkirim ke layar.</p></div>
    <Tabs value={tab} onValueChange={value => setParams({ tab: value }, { replace: true })}>
      <TabsList>{TABS.map(([id, label]) => <TabsTrigger key={id} value={id}>{label}</TabsTrigger>)}</TabsList>
      <TabsContent value="petugas" className="mt-6"><OfficersTab /></TabsContent>
      <TabsContent value="kas" className="mt-6"><FinanceTab /></TabsContent>
      <TabsContent value="kajian" className="mt-6"><KajianTab /></TabsContent>
      <TabsContent value="kutipan" className="mt-6"><QuotesTab /></TabsContent>
    </Tabs>
  </div>
}
