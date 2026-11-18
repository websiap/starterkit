/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

// Pengelolaan has no dashboard of its own: it opens on Anggota.
export default function AdminHome() {
  return <Navigate to="/admin/anggota" replace />
}
