/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

/** The sidebar's Tampilan entry opens its first page. */
export default function DesignHome() {
  return <Navigate to="/admin/design/email" replace />
}
