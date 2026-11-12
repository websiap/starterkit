/** @jsxImportSource react */
import { useLocation } from 'react-router-dom'
import { AdminQuery } from '@/features/infaq/admin/queries'
import { LinksView, type LinksQuery } from '@/features/infaq/admin/LinksView'
import type { LinkList } from '@/features/infaq/admin/ledger'

type Data = { q: LinksQuery; data: LinkList['data']; total: number; counts: { aktif: number; arsip: number } }
export default function MaterialsPage() {
  const { search } = useLocation()
  return <AdminQuery<Data> url={'/api/admin/materi' + search}>{data => <><title>Materi · Admin Infaq</title><LinksView {...data} /></>}</AdminQuery>
}
