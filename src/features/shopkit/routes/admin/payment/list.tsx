/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

/** Berdu's address for Pengaturan > Pembayaran, kept for staff who know it. */
export default function PaymentList() {
  return <Navigate to="/admin/settings/payment" replace />
}
