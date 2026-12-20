/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

export default function LegacyDesignEmailRedirect() {
  return <Navigate to="/admin/store/email" replace />
}
