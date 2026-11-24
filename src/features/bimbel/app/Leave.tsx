/** @jsxImportSource react */
import { useEffect } from 'react'

/** `/admin` is another bundle; Bimbel has one app at `/app`. */
export default function Leave() {
  useEffect(() => { window.location.replace('/app') }, [])
  return null
}
