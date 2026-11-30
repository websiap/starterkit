/** @jsxImportSource react */
import { useOutletContext } from 'react-router-dom'
import { PageHeader } from '@/ui/page'
import { Button } from '@/ui/components/button'
import type { Workspace } from '@/ui/shared'

export default function MyCourses() {
  const { user } = useOutletContext<Workspace>()
  return <div className="space-y-6">
    <PageHeader title="Kursus saya" description={`Halo, ${user.display_name || user.username}.`} />
    <Button asChild><a href="/">Lihat katalog kursus</a></Button>
  </div>
}
