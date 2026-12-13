/** @jsxImportSource react */
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Trash2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { ReportPage } from '../app/ReportPage'
import type { Report as ReportData } from '../contract'
import { DeleteReport } from './DeleteReport'

export default function Report() {
  const navigate = useNavigate()
  const [deleting, setDeleting] = useState<ReportData | null>(null)
  return <>
    <ReportPage api="/api/admin/posjaga/reports" back={{ to: '/admin/reports', label: 'Laporan' }} actions={(report) => <Button variant="outline" onClick={() => setDeleting(report)}><Trash2 />Hapus</Button>} />
    <DeleteReport report={deleting} onClose={() => setDeleting(null)} onDeleted={() => navigate('/admin/reports', { replace: true })} />
  </>
}
