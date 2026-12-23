/** @jsxImportSource react */
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'

/** Shows a link or a secret right after it was made: the server keeps only a hash and cannot show it again. */
export function CopyOnce({ value, title, description, onClose }: { value: string | null; title: string; description: string; onClose: () => void }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value ?? '')
      toast.success('Disalin.')
    } catch {
      toast.error('Tidak bisa menyalin otomatis. Pilih teksnya lalu salin.')
    }
  }
  return (
    <Dialog open={value !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Input readOnly aria-label={title} value={value ?? ''} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Tutup</Button>
          <Button onClick={() => void copy()}>
            <Copy className="size-4" />
            Salin
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
