/** @jsxImportSource react */
import { Navigate, useLocation } from 'react-router-dom'

/** Berdu's list address. The list lives at /admin/customer so the sidebar entry stays lit on /admin/customer/* pages. */
export default function CustomersRedirect() {
  const { search } = useLocation()
  return <Navigate to={`/admin/customer${search}`} replace />
}
