/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { KeyRound, Loader2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import type { InstallerConfig } from '../contract'
import { apiTokenLink, startOAuth, type Connection } from '../deploy/oauth'

// Connecting Cloudflare, shared by the installer (/app/pasang) and the kit page (/app/kit).

/**
 * The app (and Worker name, for an upgrade) to open with, from `?app=&worker=`, kept across the OAuth round trip; or
 * another page of /app to go back to once connected (`returnTo`, the kit page).
 */
export type Wanted = { app: string; worker: string; returnTo?: string }

export const isWanted = (value: unknown): value is Wanted =>
  !!value && typeof (value as Wanted).app === 'string' && typeof (value as Wanted).worker === 'string'
    && ((value as Wanted).returnTo === undefined || /^\/app\/[a-z/-]+(\?[\w=&%.-]*)?$/.test((value as Wanted).returnTo!))

export async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path)
  const body = await response.json().catch(() => ({})) as T & { error?: string }
  if (!response.ok) throw new Error(body.error ?? 'Permintaan gagal. Coba lagi.')
  return body
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * `domain`: for the custom domain page, which needs zone permissions the OAuth client does not ask for, so only an API
 * token made with the domain link is offered.
 */
export function Connect({ config, onConnected, busy, setBusy, resume, domain = false }: { config: InstallerConfig; onConnected: (connection: Connection) => void; busy: boolean; setBusy: (busy: boolean) => void; resume: Wanted; domain?: boolean }) {
  const [token, setToken] = useState('')
  const oauth = !!config.oauthClientId && !domain
  const [manual, setManual] = useState(!oauth)
  function submit(event: FormEvent) {
    event.preventDefault()
    onConnected({ token: token.trim(), expiresAt: Date.now() + 365 * 86400_000, via: 'token' })
  }
  return <CardContent className="space-y-4">
    {oauth && <div className="space-y-2">
      <Button disabled={busy} onClick={() => { setBusy(true); void startOAuth(config.oauthClientId!, resume) }}>{busy ? <Loader2 className="animate-spin" /> : <KeyRound />}Hubungkan Cloudflare</Button>
      <p className="text-sm text-muted-foreground">Cloudflare akan meminta izin <strong>Workers Admin</strong> dan <strong>R2</strong>: izin terkecil yang bisa mengunggah Worker. Akses berlaku satu jam dan tidak disimpan installer. Cabut kapan saja di dasbor Cloudflare, menu <em>My Profile → Access Management → Connected Applications</em>.</p>
    </div>}
    {oauth && !manual && <button type="button" className="text-sm underline" onClick={() => setManual(true)}>Pakai API token sendiri</button>}
    {manual && <form className="space-y-2" onSubmit={submit}>
      <Label htmlFor="api-token">API token Cloudflare</Label>
      <p className="text-sm text-muted-foreground"><a className="underline" href={apiTokenLink({ domain })} target="_blank" rel="noreferrer">Buat token</a> dengan izin yang sudah diisi ({domain ? 'Workers Scripts edit, Account Settings read, Zone read, DNS edit, Workers Routes edit' : 'Workers Scripts edit, Workers R2 Storage edit, Workers KV Storage edit, Account Settings read'}), untuk satu akun, sebaiknya dengan tanggal kedaluwarsa. Token hanya dipakai di tab ini.</p>
      <div className="flex gap-2">
        <Input id="api-token" type="password" autoComplete="off" value={token} onChange={event => setToken(event.target.value)} required minLength={20} />
        <Button type="submit" variant="outline">Pakai token</Button>
      </div>
    </form>}
  </CardContent>
}
