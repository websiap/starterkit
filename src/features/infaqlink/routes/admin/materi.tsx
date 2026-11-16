/** @jsxImportSource react */
import { useLocation } from 'react-router-dom'
import { AdminQuery } from '@/features/infaqlink/admin/queries'
import { LinksView, type LinksQuery } from '@/features/infaqlink/admin/LinksView'
import type { LinkList } from '@/features/infaqlink/admin/ledger'

type Data = { q: LinksQuery; data: LinkList['data']; total: number; counts: { aktif: number; arsip: number } }
export default function MaterialsPage() {
  const { search } = useLocation()
  return <AdminQuery<Data> url={'/api/admin/materi' + search}>{data => <><title>Materi · Admin Infaq</title><LinksView {...data} /></>}</AdminQuery>
}
