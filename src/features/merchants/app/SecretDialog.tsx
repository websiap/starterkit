/** @jsxImportSource react */
import { Check, Copy } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Label } from '@/ui/components/label'

export type Secret = { label: string; value: string }

function SecretField({ secret }: { secret: Secret }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try { await navigator.clipboard.writeText(secret.value); setCopied(true); toast.success(`${secret.label} disalin.`) }
    catch { toast.error('Gagal menyalin. Pilih teksnya lalu salin manual.') }
  }
  const id = `secret-${secret.label.replace(/\W+/g, '-').toLowerCase()}`
  return <div className="grid gap-2">
    <Label htmlFor={id}>{secret.label}</Label>
    <div className="flex gap-2">
      <input id={id} readOnly value={secret.value} onFocus={(event) => event.currentTarget.select()} className="h-9 min-w-0 flex-1 rounded-md border border-input bg-muted/40 px-3 font-mono text-xs" />
      <Button type="button" variant="outline" size="icon" onClick={copy} aria-label={`Salin ${secret.label}`}>{copied ? <Check /> : <Copy />}</Button>
    </div>
  </div>
}

/** Shows freshly generated secrets once. They cannot be shown again after the dialog closes. */
export function SecretDialog({ title, secrets, onClose, children }: { title: string; secrets: Secret[]; onClose: () => void; children?: ReactNode }) {
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" onInteractOutside={(event) => event.preventDefault()}>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>Simpan di server Anda sekarang, misalnya di variabel lingkungan.</DialogDescription></DialogHeader>
      <Alert><AlertDescription>Nilai ini hanya tampil sekali. Setelah dialog ditutup, buat yang baru bila hilang.</AlertDescription></Alert>
      {secrets.map((secret) => <SecretField key={secret.label} secret={secret} />)}
      {children}
      <DialogFooter><Button onClick={onClose}>Sudah saya simpan</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
