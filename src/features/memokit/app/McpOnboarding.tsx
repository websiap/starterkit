/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy, Plug, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { request, RequestError, type Workspace } from '@/ui/shared'
import { claudeCodeCommand, serverName } from '@/features/mcp/snippets'
import { getPublicSettings, useSiteTitle } from '@/ui/site'

const connections = '/api/mcp/connections'
const adminSettings = '/api/admin/settings'
const hiddenKey = 'memokit.mcp-onboarding.hidden'
const clients = [
  { id: 'claude', label: 'Claude' },
  { id: 'chatgpt', label: 'ChatGPT' },
  { id: 'coding-agent', label: 'Coding agent (Claude Code, Codex, Cursor / Grok Build)' },
]
type Listing = { connections: unknown[]; endpoint: string | null }
type Settings = { settings: Record<string, { value?: unknown }> }

const hidden = () => { try { return localStorage.getItem(hiddenKey) === '1' } catch { return false } }

/**
 * A card at the top of `/app` that walks the owner to a first MCP connection: turn MCP on in one click, copy the address
 * into an AI app, and see it connect. It only calls the starter's own admin settings and connection routes. It is
 * gone once a connection exists, and the owner can hide it.
 */
export default function McpOnboarding() {
  const { user } = useOutletContext<Workspace>()
  const site = useSiteTitle()
  const admin = user.role === 'admin'
  const [picked, setPicked] = useState(['claude', 'chatgpt'])
  const [busy, setBusy] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const [dismissed, setDismissed] = useState(hidden)
  const { data } = useQuery<Listing>({
    queryKey: [connections],
    // While the owner is connecting an app, look for it every few seconds.
    refetchInterval: query => query.state.data?.endpoint && query.state.data.connections.length === 0 ? 4000 : false,
  })
  const linked = !!data && data.connections.length > 0
  const pending = !!data?.endpoint && !linked
  // Remember that this visit saw the setup, so the card can say "connected" instead of vanishing.
  useEffect(() => { if (pending) setWaiting(true) }, [pending])
  const members = getPublicSettings()['mcp.access'] !== 'admin'
  if (!data || dismissed || (!admin && !members)) return null
  if (linked && !waiting) return null
  if (!data.endpoint && !admin) return null

  async function enable() {
    setBusy(true)
    try {
      // Keep what the admin already chose: an address change or a smaller client list would cut every connection.
      const { settings } = await request<Settings>(adminSettings)
      const baseUrl = settings['mcp.baseUrl']?.value
      const saved = settings['mcp.allowedClients']?.value
      await request(`${adminSettings}/mcp`, 'PUT', { changes: {
        'mcp.enabled': true,
        'mcp.baseUrl': typeof baseUrl === 'string' && baseUrl ? baseUrl : location.origin,
        'mcp.allowedClients': [...new Set([...(Array.isArray(saved) ? saved : []), ...picked])],
      } })
      toast.success('MCP aktif.')
    } catch (error) {
      const errors = error instanceof RequestError && error.data && typeof error.data === 'object' && 'errors' in error.data ? Object.values(error.data.errors as Record<string, string>) : []
      toast.error(errors[0] ?? (error instanceof Error ? error.message : 'Gagal mengaktifkan MCP.'))
    } finally { setBusy(false) }
  }

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); toast.success('Disalin.') } catch { toast.error('Tidak bisa menyalin. Salin secara manual.') }
  }

  function hide() {
    try { localStorage.setItem(hiddenKey, '1') } catch { /* private mode: hidden until reload */ }
    setDismissed(true)
  }

  const endpoint = data.endpoint
  return <Card><CardContent className="space-y-3 pt-6">
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-center gap-2 font-medium">
        {linked ? <Check className="size-4 text-green-600" /> : <Plug className="size-4" />}
        {linked ? 'Aplikasi AI terhubung' : 'Hubungkan Memokit ke aplikasi AI'}
      </div>
      <Button type="button" variant="ghost" size="icon" aria-label="Tutup" onClick={linked ? () => setWaiting(false) : hide}><X /></Button>
    </div>

    {linked && <p className="text-sm text-muted-foreground">Sekarang AI bisa membaca atau mengubah memori sesuai izin yang Anda berikan. Kelola atau cabut akses di <Link className="underline" to="/app/mcp">Koneksi MCP</Link>.</p>}

    {!linked && !endpoint && <>
      <p className="text-sm text-muted-foreground">Dengan MCP, Claude atau ChatGPT bisa membaca, mencari, atau menyimpan memori sesuai izin yang Anda berikan. Setiap aplikasi tetap meminta persetujuan Anda dan bisa dicabut kapan saja.</p>
      <fieldset className="space-y-1" disabled={busy}><legend className="text-sm font-medium">Aplikasi yang boleh terhubung</legend>
        {clients.map(client => <label key={client.id} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={picked.includes(client.id)} onChange={event => setPicked(event.target.checked ? [...picked, client.id] : picked.filter(id => id !== client.id))} />{client.label}
        </label>)}
      </fieldset>
      <p className="text-xs text-muted-foreground">Alamat aplikasi ini ({location.origin}) dipakai sebagai alamat MCP. Jika nanti pindah domain, koneksi harus dibuat ulang.</p>
      <Button type="button" disabled={busy || picked.length === 0} onClick={enable}>{busy ? 'Mengaktifkan…' : 'Aktifkan MCP'}</Button>
    </>}

    {!linked && endpoint && <>
      <p className="text-sm text-muted-foreground">Salin alamat ini ke aplikasi AI Anda, lalu setujui permintaan akses. Halaman ini mendeteksi koneksi pertama secara otomatis.</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded bg-muted px-3 py-2 text-sm">{endpoint}</code>
        <Button type="button" variant="outline" size="icon" aria-label="Salin alamat" onClick={() => copy(endpoint)}><Copy /></Button>
      </div>
      <ul className="space-y-1 text-sm text-muted-foreground">
        <li><strong className="text-foreground">Claude:</strong> <a className="underline" href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer">Connectors</a> → <strong>+ Add</strong> → <strong>Add custom connector</strong>, tempel alamat, lalu klik <strong>Continue</strong>.</li>
        <li><strong className="text-foreground">ChatGPT:</strong> <a className="underline" href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer">Plugins</a> → tombol plus → <strong>Add custom MCP server</strong>, tempel alamat di <strong>Server URL</strong>, lalu pilih <strong>OAuth</strong>.</li>
        <li><strong className="text-foreground">Claude Code:</strong> <code className="break-all">{claudeCodeCommand(serverName(site), endpoint)}</code>, lalu <code>/mcp</code> untuk masuk.</li>
      </ul>
      <p className="text-xs text-muted-foreground">Panduan lengkap (termasuk Codex, Gemini, dan token manual lewat tombol “Buat token”) ada di <Link className="underline" to="/app/mcp">Koneksi MCP</Link>.</p>
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>Menunggu koneksi pertama…</span>
        <Link className="underline" to="/app/mcp">Koneksi MCP</Link>
        <button type="button" className="underline" onClick={hide}>Sembunyikan</button>
      </div>
    </>}
  </CardContent></Card>
}
