/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

/** The sidebar's PO List entry: every /admin/po/* page highlights it. */
export default function PoHome() {
  return <Navigate to="/admin/po/list" replace />
}
