/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

export default function CourierNewRedirect() {
  return <Navigate to="/admin/store/shipping?courier=new" replace />
}
