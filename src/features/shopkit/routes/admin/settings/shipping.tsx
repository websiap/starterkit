/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

export default function LegacySettingsShippingRedirect() {
  return <Navigate to="/admin/store/shipping" replace />
}
