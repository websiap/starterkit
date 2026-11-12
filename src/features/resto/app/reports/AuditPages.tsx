/** @jsxImportSource react */
import { useParams } from 'react-router-dom'
import OutletGate from '../OutletGate'
import AuditList from './AuditList'

const Title = ({ scope }: { scope: string }) => <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Riwayat perubahan</h1><p className="text-sm text-muted-foreground">Perubahan penting {scope}: siapa, kapan, apa, dan alasannya. Tidak bisa diubah atau dihapus.</p></div>

/** Audit trail of one outlet for supervisors and company admins (the server enforces it). */
export function OutletAudit() {
  return <OutletGate roles={['supervisor']} denied="Hanya supervisor dan admin perusahaan yang dapat membuka riwayat perubahan.">
    {({ outletId }) => <div className="space-y-6"><Title scope="di outlet ini" /><AuditList url={`/api/resto/outlets/${outletId}/audit`} showOutlet={false} /></div>}
  </OutletGate>
}

/** Audit trail of the whole company for company admins (the server enforces it). */
export function CompanyAudit() {
  const { companyId } = useParams()
  return <div className="space-y-6"><Title scope="di seluruh perusahaan" /><AuditList url={`/api/resto/companies/${companyId}/audit`} showOutlet /></div>
}
