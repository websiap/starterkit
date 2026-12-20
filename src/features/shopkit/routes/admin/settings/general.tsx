/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

export default function LegacySettingsGeneralRedirect() {
  return <Navigate to="/admin/store/general" replace />
}
