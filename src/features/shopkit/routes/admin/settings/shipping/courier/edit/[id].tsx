/** @jsxImportSource react */
import { Navigate, useParams } from 'react-router-dom'

export default function LegacyCourierEditRedirect() {
  const { id } = useParams()
  return <Navigate to={id ? `/admin/store/shipping?courier=${encodeURIComponent(id)}` : '/admin/store/shipping'} replace />
}
