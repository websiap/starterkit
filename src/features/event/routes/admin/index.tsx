/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

// The areas are combined: the organizer's dashboard at /app is everyone's home, admins included.
export default function AdminHome() {
  return <Navigate to="/app" replace />
}
