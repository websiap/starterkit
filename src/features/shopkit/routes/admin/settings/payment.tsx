/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

export default function LegacySettingsPaymentRedirect() {
  return <Navigate to="/admin/store/payment" replace />
}
