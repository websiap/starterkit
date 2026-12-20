/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

export default function LegacyInventoryRedirect() {
  return <Navigate to="/admin/product/inventory" replace />
}
