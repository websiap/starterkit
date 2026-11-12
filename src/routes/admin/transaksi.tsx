/** @jsxImportSource react */
import { useLocation } from 'react-router-dom'
import { AdminQuery } from '@/features/infaq/admin/queries'
import { TransactionsView } from '@/features/infaq/admin/TransactionsView'
import { parseTxQuery } from '@/features/infaq/filters'
import type { TxList, TxDetailData } from '@/features/infaq/admin/ledger'

type Data = { list: TxList; detail: TxDetailData | null; links: { id: string; title: string }[]; archivable: number }
export default function TransactionsPage() {
  const { search } = useLocation()
  const q = parseTxQuery(search)
  return <AdminQuery<Data> url={'/api/admin/transaksi' + search} refresh>{data => <><title>Transaksi · Admin Infaq</title><TransactionsView {...data} q={q} /></>}</AdminQuery>
}
