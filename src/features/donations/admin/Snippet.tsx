/** @jsxImportSource react */
// The copyable snippets of the public distribution (INVENTORY 13.1, 13.3–13.4, 13.6; PLAN phase 8 item 2): the plain
// link and an iframe whose height follows the fragment. The embed may only be framed by an origin this site allows
// (the server answers `frame-ancestors`), and the loader below accepts a height message only from its own iframe
// window and the site's origin — a foreign frame cannot resize it or steer it. No WordPress runtime and no shortcode
// parser is involved: a legacy shortcode placement is replaced by exactly this <iframe> plus <script> pair.
import { useState } from 'react'
import { toast } from 'sonner'
import type { CampaignRow, Listing } from '@/features/donations/contract'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'

/** The iframe snippet for one fragment. `origin` is the site that serves the embed; the fragment reports its height. */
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

/** The fragments a page can paste, with the initial height each one usually needs (the loader corrects it). */
export const FRAGMENTS = [
  { id: 'progres', label: 'Progres kampanye', path: (slug: string) => `/embed/progres/${slug}`, height: 220 },
  { id: 'kampanye', label: 'Kartu kampanye', path: (slug: string) => `/embed/kampanye/${slug}`, height: 420 },
  { id: 'formulir', label: 'Formulir donasi', path: (slug: string) => `/embed/formulir/${slug}`, height: 640 },
  { id: 'total', label: 'Total donasi kampanye', path: (slug: string) => `/embed/total/${slug}`, height: 200 },
  { id: 'donatur', label: 'Daftar donatur', path: (slug: string) => `/embed/donatur/${slug}`, height: 480 },
  { id: 'kabar', label: 'Kabar terbaru', path: (slug: string) => `/embed/kabar/${slug}`, height: 480 },
  { id: 'tahun', label: 'Total satu tahun', path: () => `/embed/tahun/${new Date().getFullYear()}`, height: 200 },
  { id: 'kalkulator', label: 'Kalkulator zakat', path: () => '/embed/kalkulator', height: 520 },
] as const

/** One copyable block: the address in a monospace box and a button that copies it. */
function CopyBlock({ title, text, what }: { title: string; text: string; what: 'link' | 'snippet' }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      toast.success(what === 'link' ? 'Tautan disalin.' : 'Snippet disalin.')
    } catch {
      toast.error('Tidak bisa menyalin. Pilih teksnya dan salin sendiri.')
    }
  }
  return <div className="space-y-1">
    <p className="font-medium">{title}</p>
    <p className={`rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs ${what === 'snippet' ? 'max-h-56 overflow-auto whitespace-pre-wrap' : 'break-all'}`}>{text}</p>
    <Button variant="outline" size="sm" onClick={() => void copy()}>{copied ? 'Tersalin' : what === 'link' ? 'Salin tautan' : 'Salin snippet'}</Button>
  </div>
}

const OriginsNote = () => <p className="text-xs text-muted-foreground">
  Halaman embedding hanya boleh dipasang dari origin yang diizinkan di pengaturan “Embed → Origin yang boleh memasang
  embed”. Di luar itu peramban menolak menampilkan iframe-nya.
</p>

export function Snippet({ listing, onClose }: { listing: Listing; onClose: () => void }) {
  const path = `/embed/daftar/${listing.key}`
  return <Dialog open onOpenChange={open => !open && onClose()}>
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Snippet “{listing.name}”</DialogTitle>
        <DialogDescription>Tautan langsung membuka daftarnya; snippet iframe memasangnya di halaman lain dan menyesuaikan tingginya sendiri.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4 text-sm">
        <CopyBlock title="Tautan" text={`${window.location.origin}${path}`} what="link" />
        <CopyBlock title="Snippet iframe" text={snippetOf(window.location.origin, path)} what="snippet" />
        <OriginsNote />
      </div>
    </DialogContent>
  </Dialog>
}

/** The fragments of one campaign (or the site-wide year and calculator), each with its own snippet. */
export function FragmentSnippet({ campaigns, onClose }: { campaigns: CampaignRow[]; onClose: () => void }) {
  const [campaignId, setCampaignId] = useState(String(campaigns[0]?.id ?? ''))
  const [fragmentId, setFragmentId] = useState<string>(FRAGMENTS[0].id)
  const campaign = campaigns.find(entry => String(entry.id) === campaignId) ?? campaigns[0]
  const fragment = FRAGMENTS.find(entry => entry.id === fragmentId) ?? FRAGMENTS[0]
  const siteWide = fragment.id === 'tahun' || fragment.id === 'kalkulator'
  const path = siteWide ? fragment.path() : campaign ? fragment.path(campaign.slug) : null

  return <Dialog open onOpenChange={open => !open && onClose()}>
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Snippet potongan halaman</DialogTitle>
        <DialogDescription>Potongan satu bagian halaman kampanye: progres, formulir, total, donatur, kabar, atau kartu kampanye.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4 text-sm">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>Potongan</Label>
            <Select value={fragmentId} onValueChange={setFragmentId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{FRAGMENTS.map(entry => <SelectItem value={entry.id} key={entry.id}>{entry.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {!siteWide && <div className="space-y-2">
            <Label>Kampanye</Label>
            <Select value={campaignId} onValueChange={setCampaignId}>
              <SelectTrigger><SelectValue placeholder="Pilih kampanye" /></SelectTrigger>
              <SelectContent>{campaigns.map(entry => <SelectItem value={String(entry.id)} key={entry.id}>{entry.title}</SelectItem>)}</SelectContent>
            </Select>
          </div>}
        </div>
        {path
          ? <CopyBlock title="Snippet iframe" text={snippetOf(window.location.origin, path, fragment.height)} what="snippet" />
          : <p className="text-sm text-muted-foreground">Belum ada kampanye untuk dipasang.</p>}
        <OriginsNote />
      </div>
    </DialogContent>
  </Dialog>
}
