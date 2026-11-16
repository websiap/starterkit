/** @jsxImportSource react */
import { useLocation } from 'react-router-dom'
import { AdminQuery } from '@/features/infaqlink/admin/queries'
import { TransactionsView } from '@/features/infaqlink/admin/TransactionsView'
import { parseTxQuery } from '@/features/infaqlink/filters'
import type { TxList, TxDetailData } from '@/features/infaqlink/admin/ledger'

type Data = { list: TxList; detail: TxDetailData | null; links: { id: string; title: string }[]; archivable: number }
export default function TransactionsPage() {
  const { search } = useLocation()
  const q = parseTxQuery(search)
  return <AdminQuery<Data> url={'/api/admin/transaksi' + search} refresh>{data => <><title>Transaksi · Admin Infaq</title><TransactionsView {...data} q={q} /></>}</AdminQuery>
}
