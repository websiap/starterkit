/** @jsxImportSource react */
import { PageHeader } from '@/ui/page'
import { API } from './shared'
import { PeriodBar, StatsView, usePeriod } from './StatsView'
import { TopLinks } from './TopLinks'

export default function Analytics() {
  const period = usePeriod()
  return <div className="space-y-6">
    <PageHeader title="Analytics" description="Semua link. Buka satu link untuk melihat rinciannya." />
    <PeriodBar {...period} />
    <StatsView endpoint={`${API}/stats${period.query}`}>{(stats) => <TopLinks top={stats.top} />}</StatsView>
  </div>
}
