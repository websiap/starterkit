/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

/** `/app` and `/admin`: the site list is this app's home. */
export default function ToSites() {
  return <Navigate to="/app/sites" replace />
}
