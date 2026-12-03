/** @jsxImportSource react */
import { useEffect } from 'react'

/** `/admin` is another bundle; the app lives at `/app` (areas: 'combined'). */
export default function Leave() {
  useEffect(() => { window.location.replace('/app') }, [])
  return null
}
