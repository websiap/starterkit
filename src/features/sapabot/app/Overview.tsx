/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Circle,
  DollarSign,
  Inbox,
  LifeBuoy,
  MessageSquare,
  Users,
} from 'lucide-react'
import { PageHeader } from '@/ui/page'
import { StatCard } from '@/ui/StatCard'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { request, type Workspace } from '@/ui/shared'
import type { SapabotStatus } from '../contract'
import { useLiveInbox } from './useLiveInbox'

export default function Overview() {
  useLiveInbox()
  /** The pages under /admin are for the Pemilik only, and in the other bundle: a plain `<a>`, never a router link. */
  const isOwner = useOutletContext<Workspace>().user.role === 'admin'
  const { data: status } = useQuery({
    queryKey: ['sapabot', 'status'],
    queryFn: () => request<SapabotStatus>('/api/sapabot/status'),
  })

  /** Fixed replies and menus serve customers without AI too. */
  const canAnswer = Boolean(status && (status.aiConfigured || status.autoReplies > 0))
  const setupDone = Boolean(status && status.aiConfigured && status.connectedChannels > 0 && status.kbDocs + status.catalogItems > 0)
  const readyForCustomers = Boolean(status && canAnswer && !status.botPaused && status.connectedChannels > 0)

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
              <Link to="/app/agent/uji">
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
            readyForCustomers
              ? 'border-emerald-500/30 bg-emerald-500/5'
              : 'border-amber-500/40 bg-amber-500/10'
          }`}
        >
          <div className="flex items-center gap-2">
            {readyForCustomers ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            )}
            <span className="font-medium">
              {!canAnswer
                ? `Kunci penyedia AI belum diisi, jadi bot belum bisa membalas.${isOwner ? '' : ' Minta Pemilik mengisinya.'}`
                : status.botPaused
                  ? 'Bot sedang dijeda secara global.'
                  : status.connectedChannels === 0
                    ? `Bot sudah siap, tetapi belum ada kanal pelanggan (Telegram / WA Cloud / GOWA) yang diatur.${isOwner ? '' : ' Minta Pemilik menghubungkannya.'}`
                    : !status.aiConfigured
                      ? 'AI belum diatur. Bot hanya mengirim balasan otomatis.'
                      : `${status.botName} aktif di ${status.connectedChannels} kanal dan siap melayani pelanggan.`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {isOwner && !status.aiConfigured && (
              <Button asChild size="sm" variant="outline">
                <Link to="/app/agent?atur=koneksi">Hubungkan AI</Link>
              </Button>
            )}
            {isOwner && canAnswer && status.connectedChannels === 0 && (
              <Button asChild size="sm" variant="outline">
                <a href="/admin/sapabot/channels">Hubungkan Kanal</a>
              </Button>
            )}
            {status.botPaused && <Badge variant="warning">Dijeda</Badge>}
          </div>
        </div>
      )}

      {status?.telegramSilent && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
          <div className="flex min-w-0 flex-1 basis-64 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <span>
              <span className="font-medium">Pesan Telegram belum diterima.</span> Bot perlu dihubungkan ulang supaya orang lain
              tidak bisa mengirim pesan palsu.{!isOwner && ' Minta Pemilik melakukannya.'}
            </span>
          </div>
          {isOwner && (
            <Button asChild size="sm" variant="outline">
              <a href="/admin/sapabot/channels">Hubungkan ulang</a>
            </Button>
          )}
        </div>
      )}

      {status && !setupDone && (
        <div className="space-y-3 rounded-lg border bg-card p-5">
          <h2 className="text-sm font-semibold">Langkah Cepat Mulai Pakai SapaBot</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <OwnerLink
              isOwner={isOwner}
              to={status.aiConfigured ? '/app/agent' : '/app/agent?atur=koneksi'}
              className="flex items-start gap-2.5 rounded-md border p-3 text-sm"
              hover="transition hover:border-primary hover:bg-primary/5"
            >
              {status.aiConfigured ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              )}
              <div>
                <p className="font-medium">1. Hubungkan AI</p>
                <p className="text-xs text-muted-foreground">
                  {status.aiConfigured ? 'Kunci AI sudah tersimpan.' : isOwner ? 'Isi kunci dari penyedia AI, lalu uji koneksinya.' : 'Hanya Pemilik yang bisa mengisi kunci AI.'}
                </p>
              </div>
            </OwnerLink>

            <Link
              to="/app/kb"
              className="flex items-start gap-2.5 rounded-md border p-3 text-sm transition hover:border-primary hover:bg-primary/5"
            >
              {status.kbDocs + status.catalogItems > 0 ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              )}
              <div>
                <p className="font-medium">2. Isi Pengetahuan & Katalog</p>
                <p className="text-xs text-muted-foreground">
                  {status.kbDocs + status.catalogItems > 0
                    ? `${status.kbDocs} dokumen KB · ${status.catalogItems} produk.`
                    : 'Tambah FAQ, impor halaman web, atau daftar harga produk.'}
                </p>
              </div>
            </Link>

            <OwnerLink
              isOwner={isOwner}
              href="/admin/sapabot/channels"
              className="flex items-start gap-2.5 rounded-md border p-3 text-sm"
              hover="transition hover:border-primary hover:bg-primary/5"
            >
              {status.connectedChannels > 0 ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              )}
              <div>
                <p className="font-medium">3. Hubungkan Kanal</p>
                <p className="text-xs text-muted-foreground">
                  {status.connectedChannels > 0
                    ? `${status.connectedChannels} kanal sudah diatur.`
                    : isOwner
                      ? 'Sambungkan Telegram, WhatsApp Cloud API, atau GOWA.'
                      : 'Hanya Pemilik yang bisa menghubungkan kanal.'}
                </p>
              </div>
            </OwnerLink>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link to="/app/inbox" className="block transition hover:opacity-90">
          <StatCard label="Total Percakapan" value={String(status?.conversations ?? 0)} icon={MessageSquare} />
        </Link>
        <Link to="/app/leads" className="block transition hover:opacity-90">
          <StatCard label="Prospek Tercatat" value={String(status?.leads ?? 0)} icon={Users} />
        </Link>
        <Link to="/app/tickets" className="block transition hover:opacity-90">
          <StatCard label="Tiket Terbuka" value={String(status?.openTickets ?? 0)} icon={LifeBuoy} />
        </Link>
        <OwnerLink isOwner={isOwner} href="/admin/sapabot/costs" className="block" hover="transition hover:opacity-90">
          <StatCard
            label="Biaya AI Bulan Ini"
            value={`$${(status?.monthSpentUsd ?? 0).toFixed(4)}`}
            hint={status && status.monthlyBudgetUsd > 0 ? `Batas: $${status.monthlyBudgetUsd.toFixed(2)}` : 'Tanpa batas'}
            icon={DollarSign}
          />
        </OwnerLink>
      </div>
    </div>
  )
}

type OwnerLinkProps = { isOwner: boolean; className: string; hover: string; children: ReactNode } & ({ to: string; href?: undefined } | { href: string; to?: undefined })

/** A card that leads the Pemilik to what only they do: `to` under /app, `href` under /admin. The Tim CS only reads it. */
function OwnerLink({ isOwner, to, href, className, hover, children }: OwnerLinkProps) {
  if (!isOwner) return <div className={className}>{children}</div>
  return to === undefined
    ? <a href={href} className={`${className} ${hover}`}>{children}</a>
    : <Link to={to} className={`${className} ${hover}`}>{children}</Link>
}
