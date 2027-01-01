/** @jsxImportSource react */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { DEFAULT_TOKEN_DAYS, MAX_TOKEN_NAME, tokenDaysFor, type ManualTokenDays, type McpScope } from '@/features/mcp/contract'
import { claudeCodeCommand, codexConfig, jsonConfig, serverName } from '@/features/mcp/snippets'
import { t } from '@/locale'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { rich } from '@/ui/rich'
import { request, useUnsaved } from '@/ui/shared'
import { useSiteTitle } from '@/ui/site'
import { CopyText } from './CopyText'

const READ: McpScope[] = ['mcp:read']
const WRITE: McpScope[] = ['mcp:read', 'mcp:write']
const daysLabel = (days: ManualTokenDays) => days === 365 ? t('1 tahun') : days === DEFAULT_TOKEN_DAYS ? t('{days} hari (disarankan)', { days }) : t('{days} hari', { days })

/**
 * "Token akses manual", for an app that cannot open the consent page: the form, then the token in the same dialog. The
 * token is shown once and kept nowhere, so from the request on only the button under it closes the dialog (not Escape or
 * a click outside), and leaving the page asks first.
 */
export function ManualToken({ open, onOpenChange, opener, endpoint, time }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The button that opened the dialog: focus goes back to it. */
  opener: HTMLElement | null
  endpoint: string
  time: (iso: string) => string
}) {
  const [name, setName] = useState('')
  const [write, setWrite] = useState(false)
  const [days, setDays] = useState<ManualTokenDays>(DEFAULT_TOKEN_DAYS)
  const [creating, setCreating] = useState(false)
  const [issued, setIssued] = useState<{ token: string; expires_at: string; write: boolean } | null>(null)
  const content = useRef<HTMLDivElement>(null)
  useUnsaved(open && !!issued, creating)
  // The form is gone, and the focus with it: start at the top of the token, where a screen reader reads the new title.
  useEffect(() => { if (issued) content.current?.focus() }, [issued])
  const server = serverName(useSiteTitle())
  const allowed = tokenDaysFor(write ? WRITE : READ)

  function chooseWrite(next: boolean) {
    setWrite(next)
    const offered = tokenDaysFor(next ? WRITE : READ)
    if (!offered.includes(days)) setDays(offered.at(-1)!)
  }

  async function create(event: FormEvent) {
    event.preventDefault()
    if (creating) return
    setCreating(true)
    try {
      const result = await request<{ token: string; expires_at: string }>('/api/mcp/connections', 'POST', { name, scope: (write ? WRITE : READ).join(' '), days })
      setIssued({ ...result, write })
      setName('')
    } catch (error) { toast.error(error instanceof Error ? error.message : t('Gagal. Coba lagi.')) }
    finally { setCreating(false) }
  }

  return <Dialog open={open} onOpenChange={next => { if (!next && !creating && !issued) onOpenChange(false) }}>
    <DialogContent ref={content} tabIndex={-1} showCloseButton={!issued} className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      onCloseAutoFocus={event => { event.preventDefault(); setIssued(null); opener?.focus() }}>
      <DialogHeader>
        <DialogTitle>{issued ? t('Token akses MCP') : t('Token akses manual')}</DialogTitle>
        <DialogDescription>{issued
          ? t('Salin token ini sekarang. Token hanya ditampilkan sekali; jika hilang, cabut token lalu buat yang baru.')
          : t('Token adalah kunci rahasia pengganti halaman persetujuan. Halaman persetujuan lebih aman: buat token hanya jika aplikasi AI itu tidak bisa membukanya.')}</DialogDescription>
      </DialogHeader>
      {!issued && <form onSubmit={create} className="min-w-0 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="mcp-token-name">{t('Nama token (opsional)')}</Label>
          <Input id="mcp-token-name" value={name} maxLength={MAX_TOKEN_NAME} autoComplete="off" placeholder={t('Laptop kantor')} onChange={event => setName(event.target.value)} />
        </div>
        <fieldset className="space-y-2"><legend className="text-sm font-medium">{t('Izin token')}</legend>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="mcp-token-scope" checked={!write} onChange={() => chooseWrite(false)} />{t('Hanya baca (disarankan)')}</label>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="mcp-token-scope" checked={write} onChange={() => chooseWrite(true)} />{t('Baca dan tulis')}</label>
        </fieldset>
        <div className="space-y-2">
          <Label htmlFor="mcp-token-days">{t('Masa berlaku')}</Label>
          <Select value={String(days)} onValueChange={value => setDays(Number(value) as ManualTokenDays)}>
            <SelectTrigger id="mcp-token-days" className="w-full sm:w-64"><SelectValue /></SelectTrigger>
            <SelectContent>{allowed.map(option => <SelectItem key={option} value={String(option)}>{daysLabel(option)}</SelectItem>)}</SelectContent>
          </Select>
          {write && <p className="text-xs text-muted-foreground">{t('Token yang bisa menulis berlaku paling lama 90 hari.')}</p>}
        </div>
        {/* Not disabled while it runs: that would drop the keyboard focus. */}
        <Button type="submit" aria-disabled={creating} className="aria-disabled:opacity-50">{creating ? t('Membuat token…') : t('Buat token')}</Button>
      </form>}
      {issued && <>
        <div className="min-w-0 space-y-4 text-sm">
          <CopyText text={issued.token} label={t('Salin token')} />
          <Alert variant="destructive"><AlertDescription>{t('Token ini rahasia, seperti kata sandi. Teks di bawah juga memuatnya: jangan kirim ke orang lain dan jangan simpan di folder bersama.')}</AlertDescription></Alert>
          <p className="text-muted-foreground">{rich('Izin: {scope}. Berlaku sampai {date}.', { scope: <strong>{issued.write ? t('Baca dan tulis') : t('Baca')}</strong>, date: <strong>{time(issued.expires_at)}</strong> })}</p>
          <Tabs defaultValue="claude-code">
            <TabsList><TabsTrigger value="claude-code">Claude Code</TabsTrigger><TabsTrigger value="codex">Codex</TabsTrigger><TabsTrigger value="json">{t('Aplikasi lain')}</TabsTrigger></TabsList>
            <TabsContent value="claude-code" className="space-y-2"><p>{t('Jalankan perintah ini di terminal.')}</p><CopyText text={claudeCodeCommand(server, endpoint, issued.token)} label={t('Salin perintah')} /></TabsContent>
            <TabsContent value="codex" className="space-y-2"><p>{rich('Tambahkan teks ini di akhir file {file}.', { file: <code>~/.codex/config.toml</code> })}</p><CopyText text={codexConfig(server, endpoint, issued.token)} label={t('Salin konfigurasi')} /></TabsContent>
            <TabsContent value="json" className="space-y-2"><p>{t('Konfigurasi JSON untuk Grok Build (dulu Cursor) dan banyak aplikasi lain.')}</p><CopyText text={jsonConfig(server, endpoint, issued.token)} label={t('Salin konfigurasi')} /></TabsContent>
          </Tabs>
        </div>
        <DialogFooter><Button type="button" onClick={() => onOpenChange(false)}>{t('Saya sudah menyalin token')}</Button></DialogFooter>
      </>}
    </DialogContent>
  </Dialog>
}
