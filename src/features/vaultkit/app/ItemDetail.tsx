/** @jsxImportSource react */
// One opened item: its values with copy and reveal, the current authenticator code, and what the web does not edit.
import { useEffect, useState, type ReactNode } from 'react'
import { Copy, ExternalLink, Eye, EyeOff, Info } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import { date } from '@/ui/shared'
import { copyText } from './copy'
import { KINDS, LOGIN, websiteLink, type Detail } from './items'
import { parseTotp, totpCode } from './totp'

/** A value with its copy button; a secret one starts hidden. */
function Value({ label, value, secret = false, link, children }: { label: string; value: string; secret?: boolean; link?: string | null; children?: ReactNode }) {
  const [shown, setShown] = useState(!secret)
  return <div className="flex items-start gap-1 border-b py-2.5 last:border-b-0">
    <div className="min-w-0 flex-1 space-y-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('text-sm break-words whitespace-pre-wrap', secret && 'font-mono break-all')}>{children ?? (shown ? value : <><span aria-hidden>••••••••••</span><span className="sr-only">Tersembunyi</span></>)}</dd>
    </div>
    {secret && <Button type="button" variant="ghost" size="icon" aria-pressed={shown} aria-label={`${shown ? 'Sembunyikan' : 'Tampilkan'} ${label}`} onClick={() => setShown(value => !value)}>{shown ? <EyeOff /> : <Eye />}</Button>}
    {link && <Button asChild variant="ghost" size="icon"><a href={link} target="_blank" rel="noopener noreferrer" aria-label={`Buka ${value} di tab baru`}><ExternalLink /></a></Button>}
    <Button type="button" variant="ghost" size="icon" aria-label={`Salin ${label}`} onClick={() => void copyText(value, label)}><Copy /></Button>
  </div>
}

function TotpValue({ secret }: { secret: string }) {
  const [now, setNow] = useState<{ code: string; left: number } | null>(null)
  const totp = parseTotp(secret)
  useEffect(() => {
    const parsed = parseTotp(secret)
    if (!parsed) return
    let live = true
    const tick = () => void totpCode(parsed, Date.now()).then(next => { if (live) setNow(next) })
    tick()
    const timer = setInterval(tick, 1000)
    return () => { live = false; clearInterval(timer) }
  }, [secret])
  if (!totp) return <Value label="Kode autentikator" value={secret} secret><span className="font-sans text-destructive">Kunci autentikator tidak bisa dibaca, jadi kodenya tidak bisa dibuat. Edit item ini untuk memeriksanya.</span></Value>
  if (!now) return null
  const half = Math.ceil(now.code.length / 2)
  return <Value label="Kode autentikator" value={now.code}>
    <span className="flex flex-wrap items-baseline gap-x-3">
      <span className="font-mono text-xl font-semibold tracking-wider tabular-nums" data-testid="totp">{totp.steam ? now.code : `${now.code.slice(0, half)} ${now.code.slice(half)}`}</span>
      <span className={cn('text-xs tabular-nums', now.left <= 5 ? 'text-destructive' : 'text-muted-foreground')}>ganti dalam {now.left} detik</span>
    </span>
  </Value>
}

export function ItemDetail({ detail, folder, changedAt }: { detail: Detail; folder: string | null; changedAt: string }) {
  const { form, custom, passkeys, history, locked } = detail
  const fields = KINDS[form.type]?.fields ?? []
  const [showHistory, setShowHistory] = useState(false)
  return <div className="space-y-5">
    {locked && <Alert role="note"><Info /><AlertDescription>{locked}</AlertDescription></Alert>}
    <dl>
      {fields.map(({ key, label, secret }) => {
        const value = form.values[key]
        if (!value) return null
        return form.type === LOGIN && key === 'totp' ? <TotpValue key={key} secret={value} /> : <Value key={key} label={label} value={value} secret={secret} />
      })}
      {form.websites.map(({ uri }, index) => uri && <Value key={index} label={form.websites.length > 1 ? `Situs web ${index + 1}` : 'Situs web'} value={uri} link={websiteLink(uri)} />)}
      {form.notes && <Value label="Catatan" value={form.notes} />}
      {custom.map((field, index) => field.kind === 3 ? null
        : field.kind === 2 ? <Value key={`c${index}`} label={field.name || 'Isian tambahan'} value={field.value === 'true' ? 'Ya' : 'Tidak'} />
          : <Value key={`c${index}`} label={field.name || 'Isian tambahan'} value={field.value} secret={field.kind === 1} />)}
    </dl>
    {passkeys > 0 && <p className="text-sm text-muted-foreground">Item ini menyimpan passkey. Passkey hanya bisa dipakai dari aplikasi Bitwarden, dan tetap aman saat item diedit di sini.</p>}
    {history.length > 0 && <div>
      <Button type="button" variant="ghost" size="sm" aria-expanded={showHistory} onClick={() => setShowHistory(value => !value)}>{showHistory ? 'Tutup' : 'Lihat'} kata sandi lama ({history.length})</Button>
      {showHistory && <dl>{history.map((old, index) => <Value key={index} secret value={old.password} label={`Dipakai sampai ${Number.isNaN(Date.parse(old.date)) ? 'tanggal tidak diketahui' : date.format(new Date(old.date))}`} />)}</dl>}
    </div>}
    <p className="text-xs text-muted-foreground">{folder ? `Folder ${folder} · ` : ''}Terakhir diubah {date.format(new Date(changedAt))}</p>
  </div>
}
