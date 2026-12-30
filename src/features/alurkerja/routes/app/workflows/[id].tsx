/** @jsxImportSource react */
import { Navigate, useParams } from 'react-router-dom'

/** The builder's address in 0.1.0, kept for bookmarks. It now lives under `/app/library`, so the sidebar marks "Pustaka". */
export default function OldBuilderAddress() {
  const { id } = useParams()
  return <Navigate to={`/app/library/${id}`} replace />
}
