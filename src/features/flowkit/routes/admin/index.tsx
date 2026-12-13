/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

export default function AdminHomeRedirect() {
  return <Navigate to="/app/flows" replace />
}
