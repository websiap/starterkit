/** @jsxImportSource react */
import { AdminQuery } from '@/features/infaqlink/admin/queries'
import { VouchersView } from '@/features/infaqlink/admin/VouchersView'
import type { Db } from '@/server/db'

type Data = { vouchers: Awaited<ReturnType<Db['infaqlinkListVouchers']>> }
export default function VouchersPage() {
  return <AdminQuery<Data> url="/api/admin/voucher">{data => <><title>Voucher · Admin Infaq</title><VouchersView vouchers={data.vouchers} /></>}</AdminQuery>
}
