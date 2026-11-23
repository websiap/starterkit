/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

// Combined areas make /app's Beranda the one home: its alerts are what an administrator acts on. /admin has no page
// of its own (it had only a greeting), so it leads there instead of a dead end.
export default function Dashboard() {
  return <Navigate to="/app" replace />
}
