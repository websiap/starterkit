/** @jsxImportSource react */
import { useOutletContext } from 'react-router-dom'
import { DELETED_HISTORY_MAX, DELETED_SERVERS, RECORDING_DAYS } from '@/features/servers/contract'
import { Card, CardContent } from '@/ui/components/card'
import Missing from '@/ui/Missing'
import { PageHeader } from '@/ui/page'
import type { Workspace } from '@/ui/shared'
import { SessionHistory } from './SessionHistory'

/** An admin's look at the sessions of deleted servers, while their recordings are kept. */
export default function DeletedServersPage() {
  const { user } = useOutletContext<Workspace>()
  if (user.role !== 'admin') return <Missing />
  return <div className="space-y-6">
    <PageHeader back={{ to: '/app/servers', label: 'Server' }} title="Server yang dihapus"
      description={`Riwayat sesi dan rekamannya, sampai ${RECORDING_DAYS} hari setelah sesi berakhir (paling banyak ${DELETED_HISTORY_MAX.toLocaleString('id-ID')} sesi terbaru).`} />
    <Card><CardContent><SessionHistory serverId={DELETED_SERVERS} admin /></CardContent></Card>
  </div>
}
