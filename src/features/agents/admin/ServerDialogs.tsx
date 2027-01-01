/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Check, Copy } from 'lucide-react'
import {
  dockerComposeYaml,
  installScriptCommand,
  UNINSTALL_COMPOSE_COMMAND,
  UNINSTALL_SCRIPT_COMMAND,
  type ServerCredentialsResponse,
  type ServerView,
} from '@/features/agents/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'

function CopyBlock({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      toast.success(`${label} disalin.`)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Gagal menyalin. Salin secara manual.')
    }
  }

  return <div className="space-y-1.5">
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => void copy()}>
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        {copied ? 'Disalin' : 'Salin'}
      </Button>
    </div>
    <pre className="max-h-56 overflow-x-auto overflow-y-auto rounded-md border bg-muted p-3 font-mono text-xs whitespace-pre-wrap break-all">{value}</pre>
  </div>
}

export function InstructionsDialog({ credentials, onClose }: {
  credentials: ServerCredentialsResponse
  onClose: () => void
}) {
  const script = installScriptCommand({
    hubUrl: credentials.hubUrl,
    publicKeySsh: credentials.publicKeySsh,
    token: credentials.token,
  })
  const compose = dockerComposeYaml({
    hubUrl: credentials.hubUrl,
    publicKeySsh: credentials.publicKeySsh,
    token: credentials.token,
  })

  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Pasang agent untuk {credentials.server.name}</DialogTitle>
        <DialogDescription>
          Pilih skrip instalasi atau Docker Compose di bawah, lalu jalankan di server Anda.
        </DialogDescription>
      </DialogHeader>
      <Alert>
        <AlertDescription>
          Token ini hanya ditampilkan sekali dan tidak disimpan dalam bentuk asli. Jika hilang, buat token baru.
        </AlertDescription>
      </Alert>
      <Tabs defaultValue="script" className="w-full min-w-0">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="script">Skrip instalasi</TabsTrigger>
          <TabsTrigger value="compose">Docker Compose</TabsTrigger>
        </TabsList>
        <TabsContent value="script" className="space-y-3 pt-2">
          <CopyBlock label="Perintah Linux (systemd / OpenRC)" value={script} />
        </TabsContent>
        <TabsContent value="compose" className="space-y-3 pt-2">
          <CopyBlock label="docker-compose.yml" value={compose} />
          <p className="text-xs text-muted-foreground">Simpan sebagai <code>docker-compose.yml</code>, lalu jalankan <code>docker compose up -d</code>.</p>
        </TabsContent>
      </Tabs>
      <div className="space-y-2 border-t pt-3">
        <CopyBlock label="TOKEN" value={credentials.token} />
      </div>
      <DialogFooter>
        <Button type="button" onClick={onClose}>Selesai</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

export function UninstallDialog({ serverName, onClose }: {
  serverName: string
  onClose: () => void
}) {
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Copot agent dari {serverName}</DialogTitle>
        <DialogDescription>
          Server sudah dihapus dari Pantaw, tetapi agent di server itu masih berjalan dan terus mencoba menyambung.
          Jalankan salah satu perintah ini di server tersebut, sesuai cara pemasangannya.
        </DialogDescription>
      </DialogHeader>
      <Tabs defaultValue="script" className="w-full min-w-0">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="script">Skrip instalasi</TabsTrigger>
          <TabsTrigger value="compose">Docker Compose</TabsTrigger>
        </TabsList>
        <TabsContent value="script" className="space-y-3 pt-2">
          <CopyBlock label="Perintah Linux" value={UNINSTALL_SCRIPT_COMMAND} />
          <p className="text-xs text-muted-foreground">Menghapus layanan agent, folder dan datanya, serta pengguna <code>beszel</code>.</p>
        </TabsContent>
        <TabsContent value="compose" className="space-y-3 pt-2">
          <CopyBlock label="Perintah Docker Compose" value={UNINSTALL_COMPOSE_COMMAND} />
          <p className="text-xs text-muted-foreground">Jalankan di folder tempat <code>docker-compose.yml</code> agent disimpan.</p>
        </TabsContent>
      </Tabs>
      <DialogFooter>
        <Button type="button" onClick={onClose}>Selesai</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

export function AddServerDialog({ onClose, onCreated }: {
  onClose: () => void
  onCreated: (credentials: ServerCredentialsResponse) => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      const credentials = await request<ServerCredentialsResponse>('/api/admin/servers', 'POST', { name })
      onCreated(credentials)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah server.')
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="sm:max-w-md">
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <DialogHeader>
          <DialogTitle>Tambah server</DialogTitle>
          <DialogDescription>
            Masukkan nama server. Setelah disimpan, instruksi pemasangan agent Beszel akan ditampilkan sekali.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="server-name">Nama server</Label>
          <Input
            id="server-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="mis. web-prod-01"
            maxLength={100}
            autoFocus
            disabled={busy}
          />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Batal</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

export function RenameServerDialog({ server, onClose }: {
  server: ServerView
  onClose: () => void
}) {
  const [name, setName] = useState(server.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await request(`/api/admin/servers/${server.id}`, 'PATCH', { name })
      toast.success('Nama server diperbarui.')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah nama server.')
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="sm:max-w-md">
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <DialogHeader>
          <DialogTitle>Ubah nama server</DialogTitle>
          <DialogDescription>Masukkan nama baru untuk {server.name}.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="rename-server-name">Nama server</Label>
          <Input
            id="rename-server-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
            autoFocus
            disabled={busy}
          />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Batal</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

export function RotateTokenDialog({ server, onClose, onRotated }: {
  server: ServerView
  onClose: () => void
  onRotated: (credentials: ServerCredentialsResponse) => void
}) {
  return <ConfirmDialog
    open
    onOpenChange={(open) => { if (!open) onClose() }}
    title="Buat token baru?"
    description={`Token lama untuk ${server.name} akan berhenti berfungsi, agent yang sedang terhubung akan diputus, dan sidik jari akan disetel ulang.`}
    confirmLabel="Buat token baru"
    onConfirm={async () => {
      const credentials = await request<ServerCredentialsResponse>(`/api/admin/servers/${server.id}/token`, 'POST')
      onRotated(credentials)
    }}
  />
}

export function ResetFingerprintDialog({ server, onClose }: {
  server: ServerView
  onClose: () => void
}) {
  return <ConfirmDialog
    open
    onOpenChange={(open) => { if (!open) onClose() }}
    title="Setel ulang sidik jari?"
    description={`Sidik jari yang disimpan untuk ${server.name} akan dihapus, sehingga agent baru dengan token yang sama dapat terhubung.`}
    confirmLabel="Setel ulang sidik jari"
    onConfirm={async () => {
      await request(`/api/admin/servers/${server.id}/reset-fingerprint`, 'POST')
      toast.success('Sidik jari disetel ulang.')
    }}
  />
}

export function DeleteServerDialog({ server, onClose, onDeleted }: {
  server: ServerView
  onClose: () => void
  onDeleted: () => void
}) {
  return <ConfirmDialog
    open
    onOpenChange={(open) => { if (!open) onClose() }}
    title={`Hapus server ${server.name}?`}
    description="Agent akan diputus dan server beserta riwayatnya akan dihapus. Log peringatan tetap disimpan. Setelah itu muncul panduan mencopot agent dari server."
    confirmLabel="Hapus server"
    destructive
    onConfirm={async () => {
      await request(`/api/admin/servers/${server.id}`, 'DELETE')
      toast.success(`Server ${server.name} dihapus.`)
      onDeleted()
    }}
  />
}
