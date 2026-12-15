/** @jsxImportSource react */
import { useEffect } from 'react'

// One person runs the vault, so there is no admin dashboard: /admin opens the vault page (another bundle: a full load).
export default function AdminHome() {
  useEffect(() => { window.location.replace('/app') }, [])
  return null
}
