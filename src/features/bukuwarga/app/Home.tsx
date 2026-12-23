/** @jsxImportSource react */
import { UserCog } from 'lucide-react'
import { EmptyState, PageHeader } from '@/ui/page'
import { useMe } from './me'

export default function Home() {
  const { me, role } = useMe()
  if (!me) return null
  if (!role) return <EmptyState icon={UserCog} title="Akun Anda belum diberi peran." description="Minta admin memilih peran untuk akun ini di halaman Pengurus." />
  return <PageHeader title={me.community.name} description={`Selamat datang, ${me.name}.`} />
}
