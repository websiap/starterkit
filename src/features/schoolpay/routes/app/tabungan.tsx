/** @jsxImportSource react */
import { Navigate, useSearchParams } from 'react-router-dom'

/** Tabungan moved into the Kasir (`?mode=tabungan`); old links to /app/tabungan?siswa=… still open the student's savings. */
export default function TabunganMoved() {
  const [params] = useSearchParams()
  const next = new URLSearchParams(params)
  next.set('mode', 'tabungan')
  return <Navigate replace to={`/app/kasir?${next.toString()}`} />
}
