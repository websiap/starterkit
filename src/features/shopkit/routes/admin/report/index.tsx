/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

/** The sidebar's Laporan entry opens Penjualan. */
export default function ReportHome() {
  return <Navigate to="/admin/report/sales" replace />
}
