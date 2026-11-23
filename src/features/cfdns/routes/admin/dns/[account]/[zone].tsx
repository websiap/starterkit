/** @jsxImportSource react */
import { Navigate, useParams, useSearchParams } from 'react-router-dom'

/** The old page of a zone: its records now open in a sheet over /admin/dns. Kept so bookmarks still work. */
export default function ZoneRedirect() {
  const { zone = '' } = useParams()
  const [params] = useSearchParams()
  const q = params.get('q')
  return <Navigate replace to={`/admin/dns?zone=${zone}${q ? `&q=${encodeURIComponent(q)}` : ''}`} />
}
