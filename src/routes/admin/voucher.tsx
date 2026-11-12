/** @jsxImportSource react */
import { AdminQuery } from '@/features/infaq/admin/queries'
import { VouchersView } from '@/features/infaq/admin/VouchersView'
import type { InfaqlinkDb } from '@/server/db'

type Data = { vouchers: Awaited<ReturnType<InfaqlinkDb['listVouchers']>> }
export default function VouchersPage() {
  return <AdminQuery<Data> url="/api/admin/voucher">{data => <><title>Voucher · Admin Infaq</title><VouchersView vouchers={data.vouchers} /></>}</AdminQuery>
}
