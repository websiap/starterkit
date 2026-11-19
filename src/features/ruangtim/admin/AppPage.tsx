/** @jsxImportSource react */
import { Card, CardContent } from '@/ui/components/card'
import { PageHeader } from '@/ui/page'
import { AppIdentity } from '../app/AppIdentity'

// Pengelolaan > Logo & aplikasi: the installed app's icon and short name (also offered in Beranda's setup card).
export default function AppPage() {
  return <div className="max-w-3xl space-y-6">
    <PageHeader title="Logo & aplikasi" description="Ikon dan nama yang tampil saat Ruang Tim dipasang di HP atau komputer." />
    <Card><CardContent><AppIdentity /></CardContent></Card>
  </div>
}
