/** @jsxImportSource react */
import { useEffect } from 'react'

/** `/admin` has no page of its own: everyone starts at /app, which is another bundle (a full page load). */
export default function ToApp() {
  useEffect(() => { window.location.replace('/app') }, [])
  return null
}
