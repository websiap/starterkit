/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Pause, Play } from 'lucide-react'
import { toast } from 'sonner'
import type { SettingsMap } from '@/features/settings/contract'
import { PageHeader } from '@/ui/page'
import { Button } from '@/ui/components/button'
import { Badge } from '@/ui/components/badge'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { request, type Workspace } from '@/ui/shared'
import type { AgentSummary, SapabotStatus } from '../contract'
import { readerOf, SECTIONS, SectionCard, SectionSheet, TestConnection, type SectionId } from './AgentSettings'
import { Playground } from './Playground'

const TOOLS: Record<string, { label: string; hint: string }> = {
  searchKb: { label: 'Mencari di Basis Pengetahuan', hint: 'Membaca dokumen Anda sebelum menjawab.' },
  catalogQuery: { label: 'Mencari di Katalog', hint: 'Mencari produk, jasa, dan harganya.' },
  captureLead: { label: 'Mencatat prospek', hint: 'Menyimpan data pelanggan yang berminat.' },
  scheduleAppointment: { label: 'Membuat janji temu', hint: 'Mengecek jadwal kosong dan memesan lewat Cal.com.' },
  handoffHuman: { label: 'Memanggil tim', hint: 'Membuat tiket dan memberi tahu Pemilik.' },
  pauseBot: { label: 'Berhenti di satu percakapan', hint: 'Menjeda bot untuk pelanggan itu saja.' },
  snoozeUser: { label: 'Menunda balasan', hint: 'Diam sementara kalau pelanggan memintanya.' },
}

const isSection = (id: string | null): id is SectionId => id !== null && Object.hasOwn(SECTIONS, id)

export default function AgentPage() {
  const isOwner = useOutletContext<Workspace>().user.role === 'admin'
  const { data: status } = useQuery({ queryKey: ['sapabot', 'status'], queryFn: () => request<SapabotStatus>('/api/sapabot/status') })
  const { data: summary } = useQuery({ queryKey: ['sapabot', 'agent-config'], queryFn: () => request<AgentSummary>('/api/sapabot/agent/config') })
  const { data: own, error } = useQuery({
    queryKey: ['sapabot', 'agent-settings'], enabled: isOwner,
    queryFn: () => request<{ settings: SettingsMap }>('/api/admin/sapabot/agent/settings'),
  })

  // `?atur=koneksi` opens a section: the way here from Ringkasan and Biaya AI.
  const [params, setParams] = useSearchParams()
  const wanted = params.get('atur')
  const open = isOwner && isSection(wanted) ? wanted : null
  const setOpen = (id: SectionId | null) => setParams(id ? { atur: id } : {}, { replace: true })

  async function togglePause() {
    if (!status) return
    try {
      await request('/api/sapabot/agent/pause', 'POST', { paused: !status.botPaused })
      toast.success(status.botPaused ? 'Bot membalas lagi.' : 'Bot dijeda di semua percakapan.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah jeda bot.')
    }
  }

  async function toggleTool(tool: string) {
    try {
      await request('/api/sapabot/agent/tools/toggle', 'POST', { tool })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah kemampuan bot.')
    }
  }

  const read = own ? readerOf(own.settings) : (key: string) => summary?.values[key]
  const edit = (id: SectionId) => own ? () => setOpen(id) : undefined
  const noKey = own && !read('sapabot.aiApiKey')
  const stopped = own && !noKey && summary && !summary.aiReady

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agen Saya"
        description={isOwner
          ? 'Atur siapa bot Anda, apa yang ia ketahui, dan cara ia membalas. Lalu cobalah di Uji Bot.'
          : 'Cara bot menjawab pelanggan. Hanya Pemilik yang bisa mengubahnya.'}
        actions={status && (
          <Button size="sm" variant={status.botPaused ? 'default' : 'outline'} onClick={togglePause}>
            {status.botPaused ? <><Play className="mr-1.5 size-3.5" />Aktifkan bot</> : <><Pause className="mr-1.5 size-3.5" />Jeda bot</>}
          </Button>
        )}
      />

      {(noKey || stopped) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
          <div className="flex min-w-0 flex-1 basis-64 items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
            <span>{noKey
              ? <><span className="font-medium">Langkah pertama: hubungkan AI.</span> Bot perlu kunci API dari penyedia AI untuk menjawab sendiri.</>
              : <><span className="font-medium">AI berhenti</span> karena batas biaya bulan ini tercapai.</>}</span>
          </div>
          <Button size="sm" onClick={() => setOpen('koneksi')}>{noKey ? 'Isi kunci AI' : 'Ubah batas biaya'}</Button>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}

      {summary && status && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <Badge variant={summary.aiReady ? 'success' : 'warning'}>{summary.aiReady ? 'AI siap' : 'AI belum siap'}</Badge>
          <span className="text-muted-foreground">
            {status.connectedChannels > 0 ? `${status.connectedChannels} kanal pelanggan sudah diatur.` : 'Belum ada kanal pelanggan.'}
            {isOwner && <> <a href="/admin/sapabot/channels" className="text-foreground underline underline-offset-2">Buka Koneksi Kanal</a></>}
          </span>
        </div>
      )}

      {summary && (own || !isOwner) && (
        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard id="identitas" read={read} onEdit={edit('identitas')} />
          {own && (
            <SectionCard id="pengetahuan" read={read} onEdit={edit('pengetahuan')}>
              <p>
                Dokumen dan harga ada di <Link to="/app/kb" className="underline underline-offset-2">Basis Pengetahuan</Link> dan{' '}
                <Link to="/app/catalog" className="underline underline-offset-2">Katalog</Link>.
              </p>
            </SectionCard>
          )}
          {own && <SectionCard id="koneksi" read={read} onEdit={edit('koneksi')}>{!noKey && <TestConnection />}</SectionCard>}
          <SectionCard id="balasan" read={read} onEdit={edit('balasan')} />
        </div>
      )}

      {summary && (
        <section aria-labelledby="kemampuan" className="space-y-4 rounded-lg border bg-card p-5">
          <div>
            <h2 id="kemampuan" className="text-sm font-semibold">Kemampuan bot</h2>
            <p className="text-xs text-muted-foreground">Yang boleh dilakukan AI sendiri saat melayani pelanggan.</p>
          </div>
          <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            {summary.allTools.map(tool => {
              const on = !summary.disabledTools.includes(tool)
              const { label, hint } = TOOLS[tool] ?? { label: tool, hint: '' }
              return (
                <div key={tool} className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <Label htmlFor={`alat-${tool}`}>{label}</Label>
                    <p className="text-xs text-muted-foreground">{hint}</p>
                  </div>
                  {isOwner
                    ? <Switch id={`alat-${tool}`} checked={on} onCheckedChange={() => toggleTool(tool)} />
                    : <span id={`alat-${tool}`} className="text-sm text-muted-foreground">{on ? 'Menyala' : 'Mati'}</span>}
                </div>
              )
            })}
          </div>
        </section>
      )}

      <Playground />

      {open && own && <SectionSheet key={open} id={open} settings={own.settings} onClose={() => setOpen(null)} />}
    </div>
  )
}
