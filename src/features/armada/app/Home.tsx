/** @jsxImportSource react */
import { useOutletContext } from 'react-router-dom'
import type { Workspace } from '@/ui/shared'
import { PageHeader } from '@/ui/page'

export default function Home() {
  const { user } = useOutletContext<Workspace>()
  return <PageHeader title={`Halo, ${user.display_name || user.username}`} description="Pemesanan mobil kantor." />
}
