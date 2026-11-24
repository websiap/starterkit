/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

/** The admin side has no dashboard of its own: its first page is the accounts. */
export default function AdminHome() {
  return <Navigate replace to="/admin/users" />
}
