/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

/** The sidebar's Produk entry: every /admin/product/* page highlights it. The list keeps Berdu's address. */
export default function ProductHome() {
  return <Navigate to="/admin/product/list" replace />
}
