/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import type { AgentSummary, SapabotStatus } from '../contract'

export const AiBadge = ({ ready }: { ready: boolean }) => <Badge variant={ready ? 'success' : 'warning'}>{ready ? 'AI siap' : 'AI belum siap'}</Badge>

/** Why the AI does not answer, and the Pemilik's way to Koneksi AI. `here`: the page already is Agen Saya, tab Pengaturan. */
export function AiNotice({ status, summary, isOwner, here }: { status?: SapabotStatus; summary?: AgentSummary; isOwner: boolean; here?: boolean }) {
  if (!status || !summary || summary.aiReady) return null
  const noKey = !status.aiConfigured
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
      <div className="flex min-w-0 flex-1 basis-64 items-start gap-2">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
        <span>{noKey
          ? <><span className="font-medium">{isOwner ? 'Langkah pertama: hubungkan AI.' : 'AI belum dihubungkan.'}</span> Bot perlu kunci API dari penyedia AI untuk menjawab sendiri.{!isOwner && ' Minta Pemilik mengisinya.'}</>
          : <><span className="font-medium">AI berhenti</span> karena batas biaya bulan ini tercapai.{!isOwner && ' Pemilik bisa menaikkannya.'}</>}</span>
      </div>
      {isOwner && <Button asChild size="sm"><Link to="/app/agent?atur=koneksi" replace={here}>{noKey ? 'Isi kunci AI' : 'Ubah batas biaya'}</Link></Button>}
    </div>
  )
}
