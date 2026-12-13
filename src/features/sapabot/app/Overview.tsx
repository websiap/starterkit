/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Bot, CheckCircle2, Inbox, LifeBuoy, MessageSquare, Users, DollarSign } from 'lucide-react'
import { PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { request } from '@/ui/shared'
import type { SapabotStatus } from '../contract'
import { useLiveInbox } from './useLiveInbox'

export default function Overview() {
  useLiveInbox()
  const { data: status } = useQuery({
    queryKey: ['sapabot', 'status'],
    queryFn: () => request<SapabotStatus>('/api/sapabot/status'),
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ringkasan"
        description={
          status?.businessName
            ? `Pusat kendali ${status.botName} untuk ${status.businessName}.`
            : 'Asisten AI customer service dan penjualan multikanal siap melayani pelanggan 24/7.'
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link to="/app/inbox">
                <Inbox className="mr-1.5 h-4 w-4" />
                Buka Kotak Masuk
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/app/agent">
                <Bot className="mr-1.5 h-4 w-4" />
                Uji Bot
              </Link>
            </Button>
          </div>
        }
      />

      {status && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 text-sm ${
            status.aiConfigured && !status.botPaused
              ? 'border-emerald-500/30 bg-emerald-500/5'
              : 'border-amber-500/40 bg-amber-500/10'
          }`}
        >
          <div className="flex items-center gap-2">
            {status.aiConfigured && !status.botPaused ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-amber-600" />
            )}
            <span className="font-medium">
              {!status.aiConfigured
                ? 'API key penyedia AI belum diatur — bot belum dapat membalas otomatis.'
                : status.botPaused
                  ? 'Bot sedang dijeda secara global.'
                  : `${status.botName} aktif dan siap melayani pelanggan.`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {!status.aiConfigured && (
              <Button asChild size="sm" variant="outline">
                <Link to="/admin/settings">Atur Penyedia AI</Link>
              </Button>
            )}
            {status.botPaused && <Badge variant="warning">Dijeda</Badge>}
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total Percakapan" value={String(status?.conversations ?? 0)} icon={MessageSquare} />
        <StatCard label="Prospek Tercatat" value={String(status?.leads ?? 0)} icon={Users} />
        <StatCard label="Tiket Terbuka" value={String(status?.openTickets ?? 0)} icon={LifeBuoy} />
        <StatCard
          label="Biaya AI Bulan Ini"
          value={`$${(status?.monthSpentUsd ?? 0).toFixed(4)}`}
          hint={status && status.monthlyBudgetUsd > 0 ? `Batas: $${status.monthlyBudgetUsd.toFixed(2)}` : 'Tanpa batas'}
          icon={DollarSign}
        />
      </div>
    </div>
  )
}
