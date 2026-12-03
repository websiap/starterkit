/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

/** `/app` and `/admin`: the server list is this app's home. */
export default function ToServers() {
  return <Navigate to="/app/servers" replace />
}
