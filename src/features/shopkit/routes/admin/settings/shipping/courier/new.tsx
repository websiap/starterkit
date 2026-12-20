/** @jsxImportSource react */
import { Navigate } from 'react-router-dom'

export default function LegacyCourierNewRedirect() {
  return <Navigate to="/admin/store/shipping?courier=new" replace />
}
