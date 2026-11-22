/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

// /app is the mail: the starter's home page (replaced in src/project/config.ts) has nothing a mailbox needs.
export default function Page() {
  return <Navigate to="/app/mail" replace />
}
