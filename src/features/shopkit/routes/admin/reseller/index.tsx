/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

/** The sidebar's Reseller entry. The list keeps Berdu's address. */
export default function ResellerHome() {
  return <Navigate to="/admin/reseller/list" replace />
}
