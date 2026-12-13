/** @jsxImportSource react */
import { ReportPage } from '@/features/posjaga/app/ReportPage'

export default () => <ReportPage api="/api/posjaga/reports" back={{ to: '/app/history', label: 'Riwayat' }} />
