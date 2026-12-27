/** @jsxImportSource react */
import { useEffect } from 'react'

/** The areas are one app here, and its home is /app. That is the other bundle, so a router redirect would find no page. */
export default function AdminIndex() {
  useEffect(() => window.location.replace('/app'), [])
  return null
}
