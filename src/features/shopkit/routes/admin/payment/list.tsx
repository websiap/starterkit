/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

export default function PaymentListRedirect() {
  return <Navigate to="/admin/store/payment" replace />
}
