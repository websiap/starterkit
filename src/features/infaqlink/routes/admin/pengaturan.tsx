/** @jsxImportSource react */
import { AdminQuery } from '@/features/infaqlink/admin/queries'
import { SettingsView } from '@/features/infaqlink/admin/SettingsView'
import type { AdminSettingsData } from '@/features/infaqlink/admin/ledger'

export default function InfaqSettingsPage() {
  return <AdminQuery<AdminSettingsData> url="/api/admin/pengaturan">{data => <><title>Pengaturan · Admin Infaq</title><SettingsView {...data} /></>}</AdminQuery>
}
