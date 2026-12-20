/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

export default function LegacyStockHistoryRedirect() {
  return <Navigate to="/admin/report/stock" replace />
}
