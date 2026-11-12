/** @jsxImportSource react */
import { AdminQuery } from '@/features/infaq/admin/queries'
import { SettingsView } from '@/features/infaq/admin/SettingsView'
import type { AdminSettingsData } from '@/features/infaq/admin/ledger'

export default function InfaqSettingsPage() {
  return <AdminQuery<AdminSettingsData> url="/api/admin/pengaturan">{data => <><title>Pengaturan · Admin Infaq</title><SettingsView {...data} /></>}</AdminQuery>
}
