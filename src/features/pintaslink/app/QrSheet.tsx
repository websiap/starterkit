/** @jsxImportSource react */
import { useState } from 'react'
import { Download } from 'lucide-react'
import { toast } from 'sonner'
import { parseQrStyle, QR_DEFAULT, QR_MARGIN, type Link, type QrStyle } from '@/features/pintaslink/contract'
import { PNG_SIZES, qrContent, qrPng, qrSvg } from '@/features/pintaslink/qr'
import { FormSheet } from '@/ui/FormSheet'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { request } from '@/ui/shared'
import { QrImage } from './QrImage'
import { API, useBase, withoutScheme } from './shared'

const ECC: Record<QrStyle['ecc'], string> = { L: 'Rendah (kode paling renggang)', M: 'Sedang (disarankan)', Q: 'Tinggi', H: 'Sangat tinggi (tahan lecet)' }

function save(content: BlobPart, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** A link's QR code: preview, downloads, and its look. Mount it with a `key` per link. */
export function QrSheet({ link, onClose }: { link: Link; onClose: () => void }) {
  const [initial, setInitial] = useState(link.qr)
  const [style, setStyle] = useState(link.qr)
  const [busy, setBusy] = useState(false)
  const base = useBase()
  const checked = parseQrStyle(style)
  const dirty = JSON.stringify(style) !== JSON.stringify(initial)
  const set = (patch: Partial<QrStyle>) => setStyle((current) => ({ ...current, ...patch }))
  const content = qrContent(base, link.code)

  async function submit() {
    if (!checked.ok) return
    setBusy(true)
    try {
      await request(`${API}/links/${link.id}`, 'PATCH', { qr: style })
      setInitial(style)
      toast.success('Tampilan QR disimpan.')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan QR.') }
    finally { setBusy(false) }
  }

  return <FormSheet open onOpenChange={(open) => { if (!open) onClose() }} busy={busy} dirty={dirty} onSubmit={() => void submit()}
    title={`QR ${link.title}`} description={`Membuka ${withoutScheme(base)}/${link.code}. Tujuannya bisa diganti tanpa mencetak ulang.`} submitLabel={busy ? 'Menyimpan…' : 'Simpan tampilan'}>
    <QrImage base={base} code={link.code} style={checked.ok ? checked.value : initial} className="mx-auto w-full max-w-64 rounded-md border" />
    {link.state === 'off' && <Alert role="note"><AlertDescription>Link ini nonaktif: QR-nya bisa diunduh, tetapi pemindai melihat halaman “tidak aktif”.</AlertDescription></Alert>}
    {!checked.ok && <Alert variant="destructive" role="alert"><AlertDescription>{checked.error}</AlertDescription></Alert>}
    <div className="space-y-2">
      <p className="text-sm font-medium">Unduh</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={!checked.ok} onClick={() => save(qrSvg(content, style), 'image/svg+xml', `qr-${link.code}.svg`)}><Download />SVG</Button>
        {PNG_SIZES.map((size) => <Button key={size} type="button" variant="outline" size="sm" disabled={!checked.ok}
          onClick={() => void qrPng(content, style, size).then((png) => save(png, 'image/png', `qr-${link.code}-${size}.png`)).catch(() => toast.error('Gagal membuat PNG.'))}><Download />PNG {size}</Button>)}
      </div>
      <p className="text-xs text-muted-foreground">SVG untuk percetakan, PNG untuk dokumen dan media sosial. Coba pindai sebelum mencetak banyak.</p>
    </div>
    <div className="grid grid-cols-2 gap-4">
      {([['fg', 'Warna kode'], ['bg', 'Warna latar']] as const).map(([key, label]) => <div key={key} className="space-y-2">
        <Label htmlFor={`qr-${key}`}>{label}</Label>
        <Input id={`qr-${key}`} type="color" className="h-10 p-1" value={style[key]} onChange={(event) => set({ [key]: event.target.value })} />
      </div>)}
      <div className="space-y-2">
        <Label htmlFor="qr-margin">Tepi kosong</Label>
        <Select value={String(style.margin)} onValueChange={(margin) => set({ margin: Number(margin) })}>
          <SelectTrigger id="qr-margin" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{Array.from({ length: QR_MARGIN.max + 1 }, (_, margin) => <SelectItem key={margin} value={String(margin)}>{margin} modul</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="qr-ecc">Ketahanan</Label>
        <Select value={style.ecc} onValueChange={(ecc) => set({ ecc: ecc as QrStyle['ecc'] })}>
          <SelectTrigger id="qr-ecc" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(ECC).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </div>
    {style.margin < QR_MARGIN.recommended && <p className="text-sm text-muted-foreground" role="status">Tepi di bawah {QR_MARGIN.recommended} modul bisa membuat QR gagal dibaca bila ditempel di latar yang ramai.</p>}
    {JSON.stringify(style) !== JSON.stringify(QR_DEFAULT) && <Button type="button" variant="ghost" size="sm" onClick={() => setStyle(QR_DEFAULT)}>Kembali ke hitam putih</Button>}
  </FormSheet>
}
