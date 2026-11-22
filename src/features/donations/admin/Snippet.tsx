/** @jsxImportSource react */
// The copyable snippet of a listing (INVENTORY 13.1, PLAN phase 8 item 2): the plain link and an iframe whose height
// follows the fragment. The embed may only be framed by an origin this site allows (the server answers
// `frame-ancestors`), and the loader below accepts a height message only from its own iframe window and the site's
// origin — a foreign frame cannot resize it or steer it.
import { useState } from 'react'
import { toast } from 'sonner'
import type { Listing } from '@/features/donations/contract'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'

/** The iframe snippet for one listing. `origin` is the site that serves the embed; the fragment reports its height. */
export function snippetOf(origin: string, path: string, height = 480) {
  const src = `${origin}${path}`
  return `<iframe src="${src}" title="Kampanye" width="100%" height="${height}" style="border:0;overflow:hidden" loading="lazy" scrolling="no"></iframe>
<script>
(function () {
  var frame = document.currentScript.previousElementSibling;
  window.addEventListener('message', function (event) {
    if (event.source !== frame.contentWindow) return;
    if (event.origin !== ${JSON.stringify(origin)}) return;
    if (!event.data || event.data.type !== 'donations:embed-height') return;
    var height = Number(event.data.height);
    if (height > 0) frame.style.height = Math.ceil(height) + 'px';
  });
})();
</script>`
}

export function Snippet({ listing, onClose }: { listing: Listing; onClose: () => void }) {
  const path = `/embed/daftar/${listing.key}`
  const [copied, setCopied] = useState<string | null>(null)
  const snippet = snippetOf(window.location.origin, path)

  async function copy(text: string, which: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(which)
      toast.success(which === 'link' ? 'Tautan disalin.' : 'Snippet disalin.')
    } catch {
      toast.error('Tidak bisa menyalin. Pilih teksnya dan salin sendiri.')
    }
  }

  return <Dialog open onOpenChange={open => !open && onClose()}>
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Snippet “{listing.name}”</DialogTitle>
        <DialogDescription>Tautan langsung membuka daftarnya; snippet iframe memasangnya di halaman lain dan menyesuaikan tingginya sendiri.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4 text-sm">
        <div className="space-y-1">
          <p className="font-medium">Tautan</p>
          <p className="break-all rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs">{`${window.location.origin}${path}`}</p>
          <Button variant="outline" size="sm" onClick={() => void copy(`${window.location.origin}${path}`, 'link')}>
            {copied === 'link' ? 'Tersalin' : 'Salin tautan'}
          </Button>
        </div>
        <div className="space-y-1">
          <p className="font-medium">Snippet iframe</p>
          <pre className="max-h-56 overflow-auto rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs whitespace-pre-wrap">{snippet}</pre>
          <Button variant="outline" size="sm" onClick={() => void copy(snippet, 'snippet')}>
            {copied === 'snippet' ? 'Tersalin' : 'Salin snippet'}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Halaman embedding hanya boleh dipasang dari origin yang diizinkan di pengaturan “Origin embed”. Di luar itu
          peramban menolak menampilkan iframe-nya.
        </p>
      </div>
    </DialogContent>
  </Dialog>
}
