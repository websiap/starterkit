/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

// The areas are combined: the Inbox at /app is everyone's home; an admin opening /admin lands on the products.
export default function AdminHome() {
  return <Navigate to="/admin/feedback/produk" replace />
}
