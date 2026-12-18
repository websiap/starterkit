/** @jsxImportSource react */
import { useEffect } from 'react'

export default function AdminHome() {
  useEffect(() => { location.replace('/app') }, [])
  return <a href="/app">Buka Memokit</a>
}
