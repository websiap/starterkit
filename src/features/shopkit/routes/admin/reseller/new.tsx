/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

/** Berdu's Tambah Grup address: the list opens its form. */
export default function NewResellerGroup() {
  return <Navigate to="/admin/reseller/list?new=1" replace />
}
