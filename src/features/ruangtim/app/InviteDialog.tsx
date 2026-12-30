/** @jsxImportSource react */
import { useRef, useState, type FormEvent } from 'react'
import { Check, Copy, Mail, MessageCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'
import { OwnPasswordField, useConfirmsAdminChanges } from '@/features/auth/admin/OwnPassword'
import { invitableRoles, makesAdmin, ROLE_LABELS, type CompanyRole } from '../access'
import { LIMITS, type CreateInvitationsResult, type Invitation, type IssuedInvitation, type Me } from '../contract'
import { dateFormat } from './format'
import { ROLE_HINTS } from './people'

/** The message one person receives, for WhatsApp or copying. */
export function invitationMessage(invitation: IssuedInvitation, company: string, timeZone: string) {
  const greeting = invitation.fullName ? `Halo ${invitation.fullName},` : 'Halo,'
  return `${greeting} ${invitation.invitedBy} mengundangmu ke ruang kerja ${company}. Buka tautan ini untuk bergabung (berlaku sampai ${dateFormat(timeZone).format(invitation.expiresAt)}):\n${invitation.link}`
}

/** One message listing everyone's link, for a WhatsApp group. */
export function groupMessage(invitations: IssuedInvitation[], company: string, timeZone: string) {
  const until = invitations[0] ? dateFormat(timeZone).format(invitations[0].expiresAt) : ''
  const lines = invitations.map(i => `• ${i.fullName || i.email}: ${i.link}`)
  return `Halo semua, mulai sekarang kita bekerja di ruang kerja ${company}. Buka tautan atas namamu untuk bergabung (berlaku sampai ${until}):\n${lines.join('\n')}`
}

const MAIL_LABELS: Record<NonNullable<Invitation['mail']>['status'], string> = {
  pending: 'Email dalam antrean', sending: 'Email sedang dikirim', sent: 'Email terkirim', failed: 'Email gagal',
}

/** Where the invitation email stands, with the server's error on a failure. Nothing when no email was sent. */
export function MailBadge({ mail }: { mail: Invitation['mail'] }) {
  if (!mail) return null
  const retrying = mail.status === 'pending' && mail.error
  return <Badge variant="outline" className={mail.status === 'failed' ? 'text-destructive' : undefined} title={mail.error ?? undefined}>
    <Mail />{retrying ? 'Email dicoba lagi' : MAIL_LABELS[mail.status]}
  </Badge>
}

export const whatsappHref = (message: string) => `https://wa.me/?text=${encodeURIComponent(message)}`

async function copy(text: string, done: string) {
  try { await navigator.clipboard.writeText(text); toast.success(done); return true }
  catch { toast.error('Tidak bisa menyalin. Salin manual dari kotak di atas.'); return false }
}

/** The links just made or resent: per person WhatsApp and copy, plus one message for a group. */
export function IssuedLinks({ invitations, me }: { invitations: IssuedInvitation[]; me: Me }) {
  const [copied, setCopied] = useState<number | null>(null)
  return <div className="space-y-3">
    <ul className="divide-y rounded-lg border">
      {invitations.map(invitation => {
        const message = invitationMessage(invitation, me.company.name, me.company.timeZone)
        return <li key={invitation.id} className="flex flex-wrap items-center gap-2 p-3">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{invitation.fullName || invitation.email}</p>
            <p className="truncate text-xs text-muted-foreground">{invitation.fullName ? `${invitation.email} · ` : ''}{ROLE_LABELS[invitation.role]}</p>
          </div>
          <MailBadge mail={invitation.mail} />
          <Button asChild size="sm" variant="outline"><a href={whatsappHref(message)} target="_blank" rel="noreferrer"><MessageCircle />WhatsApp</a></Button>
          <Button size="sm" variant="outline" aria-label={`Salin tautan untuk ${invitation.email}`}
            onClick={async () => { if (await copy(message, 'Pesan undangan disalin.')) setCopied(invitation.id) }}>
            {copied === invitation.id ? <Check /> : <Copy />}Salin
          </Button>
        </li>
      })}
    </ul>
    {invitations.length > 1 && <Button variant="outline" className="w-full" onClick={() => void copy(groupMessage(invitations, me.company.name, me.company.timeZone), 'Pesan grup disalin.')}>
      <Copy />Salin pesan grup ({invitations.length} orang)
    </Button>}
    {invitations.some(invitation => invitation.mail) && <p className="text-xs text-muted-foreground">Tautan juga dikirim lewat email. WhatsApp dan Salin tetap bisa dipakai jika email tidak sampai.</p>}
    <p className="text-xs text-muted-foreground">Tautan hanya tampil sekarang. Jika hilang, kirim ulang dari daftar undangan: tautan lama berhenti berlaku.</p>
  </div>
}

/**
 * Undang orang: one email per line (a name may come before it), a company role, and rooms to join. Then the links,
 * each with "Kirim lewat WhatsApp".
 */
export function InviteDialog({ me, open, onOpenChange, roomId }: { me: Me; open: boolean; onOpenChange: (open: boolean) => void; roomId?: number }) {
  const roles = invitableRoles(me.role)
  const [text, setText] = useState('')
  const [role, setRole] = useState<CompanyRole>('member')
  const [rooms, setRooms] = useState<number[]>(roomId ? [roomId] : [])
  const [sendEmail, setSendEmail] = useState(true)
  const [ownPassword, setOwnPassword] = useState('')
  const asksPassword = useConfirmsAdminChanges() && makesAdmin(null, role)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<CreateInvitationsResult | null>(null)
  const choosable = me.rooms.filter(room => room.kind !== 'hq' && !room.archived && (room.member || me.role === 'owner' || me.role === 'admin'))
  const lines = text.split('\n').filter(line => line.trim()).length
  // Real people never join sample data (sample.ts): removing it would remove them too.
  if (me.company.sample) return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Undang tim</DialogTitle>
        <DialogDescription>Ruang kerja ini masih berisi data contoh. Hapus data contoh dulu (tanda "Data contoh" di bar atas), lalu undang tim ke ruang kerja yang bersih.</DialogDescription>
      </DialogHeader>
      <DialogFooter><Button onClick={() => onOpenChange(false)}>Mengerti</Button></DialogFooter>
    </DialogContent>
  </Dialog>

  function close(next: boolean) {
    if (pending.current) return
    onOpenChange(next)
    if (!next) { setText(''); setResult(null); setError(''); setRole('member'); setRooms(roomId ? [roomId] : []); setSendEmail(true); setOwnPassword('') }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending.current || !lines || lines > LIMITS.invitationsAtOnce) return
    pending.current = true
    setBusy(true); setError('')
    try {
      setResult(await request<CreateInvitationsResult>('/api/ruangtim/invitations', 'POST', { text, role, roomIds: rooms, sendEmail: me.company.mail && sendEmail, ...(asksPassword ? { current_password: ownPassword } : {}) }))
      setOwnPassword('')
    }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Gagal membuat undangan.') }
    finally { pending.current = false; setBusy(false) }
  }

  return <Dialog open={open} onOpenChange={close}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{result ? 'Bagikan tautan undangan' : 'Undang orang'}</DialogTitle>
        <DialogDescription>{result
          ? 'Kirim setiap tautan ke orangnya. Mereka mengisi nama dan kata sandi, lalu langsung masuk.'
          : `Tulis satu orang per baris, paling banyak ${LIMITS.invitationsAtOnce}. Nama boleh ditulis sebelum email.`}</DialogDescription>
      </DialogHeader>
      {result ? <div className="space-y-4">
        {result.created.length > 0 ? <IssuedLinks invitations={result.created} me={me} /> : <p className="text-sm text-muted-foreground">Tidak ada undangan baru.</p>}
        {result.skipped.length > 0 && <Alert><AlertDescription>
          <p className="font-medium text-foreground">{result.skipped.length} baris dilewati:</p>
          <ul className="mt-1 list-disc pl-5">{result.skipped.map(skip => <li key={skip.line}><span className="font-mono text-xs">{skip.line}</span>: {skip.reason}</li>)}</ul>
        </AlertDescription></Alert>}
        <DialogFooter><Button onClick={() => close(false)}>Selesai</Button></DialogFooter>
      </div>
      : <form onSubmit={submit} aria-busy={busy}><fieldset disabled={busy} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="invite-text">Nama dan email</Label>
          <Textarea id="invite-text" value={text} onChange={event => setText(event.target.value)} rows={5} required autoFocus
            placeholder={'Budi Santoso budi@contoh.co.id\nsari@contoh.co.id'} className="text-sm" />
          <p className={lines > LIMITS.invitationsAtOnce ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{lines} dari {LIMITS.invitationsAtOnce} orang</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="invite-role">Peran di perusahaan</Label>
          <Select value={role} onValueChange={value => { setRole(value as CompanyRole); setOwnPassword('') }}>
            <SelectTrigger id="invite-role" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{roles.map(option => <SelectItem key={option} value={option}>{ROLE_LABELS[option]}</SelectItem>)}</SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{ROLE_HINTS[role]}</p>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Ruang</legend>
          <p className="text-xs text-muted-foreground">Semua orang otomatis masuk {me.rooms.find(room => room.kind === 'hq')?.name ?? 'HQ'}.</p>
          {choosable.length > 0 && <div className="grid gap-2 sm:grid-cols-2">{choosable.map(room => <label key={room.id} className="flex items-center gap-2 text-sm">
            <Checkbox checked={rooms.includes(room.id)} onCheckedChange={on => setRooms(current => on ? [...current, room.id] : current.filter(id => id !== room.id))} />{room.name}
          </label>)}</div>}
        </fieldset>
        {me.company.mail && <label className="flex items-start gap-2 text-sm">
          <Checkbox checked={sendEmail} onCheckedChange={on => setSendEmail(on === true)} className="mt-0.5" />
          <span>Kirim juga lewat email<span className="block text-xs text-muted-foreground">Tautan tetap tampil untuk dibagikan lewat WhatsApp atau disalin.</span></span>
        </label>}
        {asksPassword && <OwnPasswordField value={ownPassword} onChange={event => setOwnPassword(event.target.value)} />}
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={() => close(false)}>Batal</Button>
          <Button type="submit" disabled={busy || lines === 0 || lines > LIMITS.invitationsAtOnce}>{busy ? 'Membuat…' : lines > 1 ? `Buat ${lines} undangan` : 'Buat undangan'}</Button>
        </DialogFooter>
      </fieldset></form>}
    </DialogContent>
  </Dialog>
}
