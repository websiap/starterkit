/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

/** The sidebar's Order entry: every /admin/order/* page highlights it. The list keeps Berdu's address. */
export default function OrderHome() {
  return <Navigate to="/admin/order/list" replace />
}
