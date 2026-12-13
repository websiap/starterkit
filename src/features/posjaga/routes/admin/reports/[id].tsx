/** @jsxImportSource react */
import { ReportPage } from '@/features/posjaga/app/ReportPage'

export default () => <ReportPage api="/api/admin/posjaga/reports" back={{ to: '/admin/reports', label: 'Laporan' }} />
