/** @jsxImportSource react */
import { useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CheckSquare, FolderKanban, ShieldCheck } from 'lucide-react'
import { ORG_ROLE_LABELS, type OrgMembership } from '@/features/alurkerja/contract'
import { Badge } from '@/ui/components/badge'
import { Card, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { PageHeader } from '@/ui/page'
import type { Workspace } from '@/ui/shared'

export default function Home() {
  const { user } = useOutletContext<Workspace>()
  const { data: membership } = useQuery<OrgMembership>({ queryKey: ['/api/alurkerja/me'] })
  const roleLabel = membership ? ORG_ROLE_LABELS[membership.orgRole] : '–'

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Halo, ${user.display_name || user.username}`}
        description="Ruang kerja AlurKerja siap digunakan. Modul Pustaka, Editor Alur Kerja, dan Eksekusi masuk di Fase 1."
        actions={<Badge variant="secondary">Peran: {roleLabel}</Badge>}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CheckSquare className="mb-2 size-5 text-primary" />
            <CardTitle>Tugas Saya</CardTitle>
            <CardDescription>Daftar tugas eksekusi dan tugas pribadi (Fase 1).</CardDescription>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <FolderKanban className="mb-2 size-5 text-primary" />
            <CardTitle>Pustaka &amp; SOP</CardTitle>
            <CardDescription>Folder organisasi, template alur kerja berversi, dan halaman SOP (Fase 1–2).</CardDescription>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <ShieldCheck className="mb-2 size-5 text-primary" />
            <CardTitle>Akses Terkendali</CardTitle>
            <CardDescription>
              Anda tergabung dalam {membership ? membership.groupIds.length : '–'} grup organisasi.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    </div>
  )
}
