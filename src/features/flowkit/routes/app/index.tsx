/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

export default function AppHomeRedirect() {
  return <Navigate to="/app/flows" replace />
}
