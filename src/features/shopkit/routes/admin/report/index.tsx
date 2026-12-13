/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'
import { currentAccess } from '@/features/shopkit/access-client'
import { menuTarget } from '@/features/shopkit/permissions'

/** The sidebar's Laporan entry opens Penjualan, or the first report this staff account may open. */
export default function ReportHome() {
  const target = menuTarget(currentAccess(), '/admin/report')
  return <Navigate to={target === null || target === '/admin/report' ? '/admin/report/sales' : target} replace />
}
