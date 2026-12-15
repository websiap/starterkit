/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

// The vault page lived here before it became the app's home; old links and bookmarks still land on it.
export default function OldVaultPath() {
  return <Navigate to="/app" replace />
}
