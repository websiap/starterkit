/** @jsxImportSource react */
// Anggota (Pengelolaan): the company's people and open invitations. Roles, deactivation, removal, temporary
// passwords, and handing over Super User. The server decides; this page hides what the signed-in person cannot do.
import { useRef, useState, type ComponentProps } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Crown, KeyRound, Mail, RotateCw, Shield, Trash2, UserCheck, UserPlus, UserX, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { queryClient, request } from '@/ui/shared'
import { OwnPasswordField, useConfirmsAdminChanges } from '@/features/auth/admin/OwnPassword'
import { canChangeRole, canManagePerson, can, COMPANY_ROLES, makesAdmin, ROLE_LABELS, starterRole, type CompanyRole } from '../access'
import type { Invitation, IssuedInvitation, Me, Member } from '../contract'
import { SensitiveDialog } from '../app/feedback'
import { dateFormat, relativeTime } from '../app/format'
import { InviteDialog, IssuedLinks, MailBadge } from '../app/InviteDialog'
import { useMe } from '../app/me'
import { PersonAvatar, RoleBadge, ROLE_HINTS } from '../app/people'

const FACETS: Facet[] = [
  { id: 'role', title: 'Peran', options: COMPANY_ROLES.map(role => ({ value: role, label: ROLE_LABELS[role] })) },
  { id: 'status', title: 'Status', options: [{ value: 'active', label: 'Aktif' }, { value: 'inactive', label: 'Nonaktif' }] },
]
const FACET_IDS = FACETS.map(facet => facet.id)

type Dialog =
  | { kind: 'role' | 'deactivate' | 'remove' | 'password' | 'transfer'; member: Member }
  | { kind: 'temporary'; member: Member; password: string }
  | { kind: 'links'; invitations: IssuedInvitation[] }
  | { kind: 'revoke' | 'resend'; invitation: Invitation }

/**
 * A `SensitiveDialog` for a change that may open an admin account: when it does (`opensAdmin`) and the setting is on,
 * it asks for the signed-in admin's own password. `onConfirm` gets what to add to the request's body.
 */
function AdminAccessDialog({ opensAdmin, onConfirm, children, ...props }: Omit<ComponentProps<typeof SensitiveDialog>, 'open' | 'onConfirm'> & {
  opensAdmin: boolean
  onConfirm: (own: { current_password?: string }) => unknown
}) {
  const [password, setPassword] = useState('')
  const asks = useConfirmsAdminChanges() && opensAdmin
  return <SensitiveDialog {...props} open onConfirm={() => onConfirm(asks ? { current_password: password } : {})}>
    {(children || asks) && <div className="space-y-4">
      {children}
      {asks && <OwnPasswordField value={password} onChange={event => setPassword(event.target.value)} />}
    </div>}
  </SensitiveDialog>
}

function RoleDialog({ member, me, onClose }: { member: Member; me: Me; onClose: () => void }) {
  const [role, setRole] = useState<CompanyRole>(member.role)
  const options = COMPANY_ROLES.filter(option => option === member.role || canChangeRole(me, member, option))
  return <AdminAccessDialog opensAdmin={makesAdmin(member.role, role)} onOpenChange={open => { if (!open) onClose() }} title={`Ubah peran ${member.fullName}`}
    effect={`${member.fullName} akan menjadi ${ROLE_LABELS[role]}: ${ROLE_HINTS[role].toLowerCase()}`}
    action="Ubah peran" onConfirm={async own => {
      if (role === member.role) return
      await request(`/api/admin/ruangtim/members/${member.id}`, 'PATCH', { role, ...own })
      toast.success(`${member.fullName} sekarang ${ROLE_LABELS[role]}.`)
    }}>
    <Select value={role} onValueChange={value => setRole(value as CompanyRole)}>
      <SelectTrigger className="w-full" aria-label="Peran baru"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map(option => <SelectItem key={option} value={option}>{ROLE_LABELS[option]}</SelectItem>)}</SelectContent>
    </Select>
  </AdminAccessDialog>
}

function copy(text: string) {
  navigator.clipboard.writeText(text).then(() => toast.success('Disalin.'), () => toast.error('Tidak bisa menyalin.'))
}

async function resendInvitation(me: Me, invitation: Invitation, own: { current_password?: string } = {}) {
  const issued = await request<IssuedInvitation>(`/api/ruangtim/invitations/${invitation.id}/resend`, 'POST', { sendEmail: me.company.mail, ...own })
  void queryClient.invalidateQueries({ queryKey: ['/api/ruangtim/invitations'] })
  return issued
}

/** `onConfirmResend`: a new link for an Administrator asks for one's own password first, in a dialog of the page. */
function Invitations({ me, onLinks, onConfirmResend, onRevoke }: { me: Me; onLinks: (invitations: IssuedInvitation[]) => void; onConfirmResend: (invitation: Invitation) => void; onRevoke: (invitation: Invitation) => void }) {
  const confirms = useConfirmsAdminChanges()
  const { data, error } = useQuery<Invitation[]>({ queryKey: ['/api/ruangtim/invitations'] })
  const [resending, setResending] = useState<number | null>(null)
  const pending = useRef(false)
  const format = dateFormat(me.company.timeZone)
  if (error) return <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return null
  if (!data.length) return <EmptyState icon={Mail} title="Tidak ada undangan terbuka" description="Undangan yang belum dipakai tampil di sini sampai orangnya bergabung." />
  async function resend(invitation: Invitation) {
    if (pending.current) return
    if (confirms && makesAdmin(null, invitation.role)) return onConfirmResend(invitation)
    pending.current = true
    setResending(invitation.id)
    try { onLinks([await resendInvitation(me, invitation)]) }
    catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal mengirim ulang.') }
    finally { pending.current = false; setResending(null) }
  }
  return <ul className="divide-y rounded-lg border">{data.map(invitation => <li key={invitation.id} className="flex flex-wrap items-center gap-3 p-3">
    <div className="min-w-0 flex-1">
      <p className="truncate font-medium">{invitation.fullName || invitation.email}</p>
      <p className="truncate text-xs text-muted-foreground">
        {invitation.fullName && `${invitation.email} · `}{ROLE_LABELS[invitation.role]}{invitation.rooms.length > 0 && ` · ${invitation.rooms.map(room => room.name).join(', ')}`}
        {' · '}diundang {invitation.invitedBy}, {relativeTime(invitation.createdAt)}
      </p>
    </div>
    <MailBadge mail={invitation.mail} />
    {invitation.status === 'expired'
      ? <Badge variant="outline" className="text-destructive">Kedaluwarsa</Badge>
      : <Badge variant="secondary">Berlaku s.d. {format.format(invitation.expiresAt)}</Badge>}
    <div className="flex gap-1">
      <Button size="sm" variant="outline" disabled={resending !== null} onClick={() => void resend(invitation)}><RotateCw />{resending === invitation.id ? 'Mengirim ulang…' : 'Kirim ulang'}</Button>
      <Button size="sm" variant="ghost" disabled={resending !== null} aria-label={`Cabut undangan ${invitation.email}`} onClick={() => onRevoke(invitation)}><XCircle /></Button>
    </div>
  </li>)}</ul>
}

export default function Anggota() {
  const { data: me } = useMe()
  const table = useDataTable<Member>({ endpoint: '/api/admin/ruangtim/members', facets: FACET_IDS, defaultSort: 'name' })
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [inviting, setInviting] = useState(false)
  const [activating, setActivating] = useState<number | null>(null)
  const activationPending = useRef(false)
  const close = () => setDialog(null)
  if (!me) return null
  if (!can(me.role, 'members.manage')) return <Alert variant="destructive"><AlertDescription>Hanya Super User dan Administrator yang mengelola anggota.</AlertDescription></Alert>
  const format = dateFormat(me.company.timeZone)

  async function setActive(member: Member, active: boolean) {
    if (activationPending.current) return
    activationPending.current = true
    setActivating(member.id)
    try {
      await request(`/api/admin/ruangtim/members/${member.id}`, 'PATCH', { active })
      toast.success(active ? `${member.fullName} aktif kembali.` : `${member.fullName} dinonaktifkan.`)
    } finally { activationPending.current = false; setActivating(null) }
  }

  const columns: Column<Member>[] = [
    { id: 'name', header: 'Nama', sortable: true, cell: m => <span className="flex min-w-0 items-center gap-2.5">
      <PersonAvatar id={m.id} name={m.fullName} />
      <span className="min-w-0"><span className="flex flex-wrap items-center gap-1.5 font-medium break-words sm:flex-nowrap sm:truncate">{m.fullName}{m.id === me.id && <Badge variant="outline">Kamu</Badge>}</span>
        <span className="block text-xs break-all text-muted-foreground sm:truncate">{m.email}</span></span>
    </span> },
    { id: 'role', header: 'Peran', sortable: true, cell: m => <RoleBadge role={m.role} /> },
    { id: 'status', header: 'Status', cell: m => activating === m.id ? <span role="status" className="text-muted-foreground">Memproses…</span> : m.active ? <Badge variant="outline">Aktif</Badge> : <Badge variant="destructive">Nonaktif</Badge> },
    { id: 'rooms', header: 'Ruang', cell: m => <span className="text-muted-foreground">{m.rooms ? `${m.rooms} ruang` : 'HQ saja'}</span> },
    { id: 'joined_at', header: 'Bergabung', sortable: true, cell: m => <span className="text-muted-foreground">{format.format(m.joinedAt)}</span> },
  ]

  return <div className="space-y-6">
    <PageHeader title="Anggota" description="Orang di perusahaan, peran mereka, dan undangan yang belum dipakai."
      actions={<Button onClick={() => setInviting(true)}><UserPlus />Undang orang</Button>} />
    <Tabs defaultValue="people">
      <TabsList><TabsTrigger value="people">Orang</TabsTrigger><TabsTrigger value="invitations">Undangan</TabsTrigger></TabsList>
      <TabsContent value="people" className="pt-4">
        <DataTable table={table} columns={columns} facets={FACETS} rowKey={m => m.id} mobileCards searchPlaceholder="Cari nama atau email…" empty="Belum ada orang."
          actions={m => <RowActions label={`Aksi untuk ${m.fullName}`}
            actions={[
              { label: 'Ubah peran', icon: Shield, hidden: m.role === 'owner' || m.id === me.id, onSelect: () => setDialog({ kind: 'role', member: m }) },
              { label: 'Atur ulang kata sandi', icon: KeyRound, hidden: !canManagePerson(me, m), onSelect: () => setDialog({ kind: 'password', member: m }) },
              { label: 'Aktifkan kembali', icon: UserCheck, hidden: m.active || activating !== null || !canManagePerson(me, m), onSelect: () => { setActive(m, true).catch(error => toast.error(error instanceof Error ? error.message : 'Gagal.')) } },
              { label: 'Jadikan Super User', icon: Crown, hidden: !can(me.role, 'owner.transfer') || m.id === me.id || !m.active, onSelect: () => setDialog({ kind: 'transfer', member: m }) },
            ]}
            danger={[
              { label: 'Nonaktifkan', icon: UserX, hidden: !m.active || !canManagePerson(me, m), onSelect: () => setDialog({ kind: 'deactivate', member: m }) },
              { label: 'Hapus dari perusahaan', icon: Trash2, hidden: !canManagePerson(me, m), onSelect: () => setDialog({ kind: 'remove', member: m }) },
            ]} />} />
      </TabsContent>
      <TabsContent value="invitations" className="pt-4">
        <Invitations me={me} onLinks={invitations => setDialog({ kind: 'links', invitations })} onConfirmResend={invitation => setDialog({ kind: 'resend', invitation })}
          onRevoke={invitation => setDialog({ kind: 'revoke', invitation })} />
      </TabsContent>
    </Tabs>

    <InviteDialog me={me} open={inviting} onOpenChange={setInviting} />
    {dialog?.kind === 'role' && <RoleDialog member={dialog.member} me={me} onClose={close} />}
    {dialog?.kind === 'deactivate' && <SensitiveDialog open onOpenChange={open => { if (!open) close() }} title={`Nonaktifkan ${dialog.member.fullName}?`}
      effect="Ia langsung keluar dari semua sesi dan tidak bisa masuk sampai diaktifkan kembali. Tugas dan tulisannya tetap ada."
      action="Nonaktifkan" destructive onConfirm={() => setActive(dialog.member, false)} />}
    {dialog?.kind === 'remove' && <SensitiveDialog open onOpenChange={open => { if (!open) close() }} title={`Hapus ${dialog.member.fullName} dari perusahaan?`}
      effect="Akunnya dihapus dan tidak bisa dipulihkan. Tugas, komentar, dan berkasnya tetap ada atas nama “Mantan anggota”."
      action="Hapus orang ini" destructive onConfirm={async () => {
        await request(`/api/admin/ruangtim/members/${dialog.member.id}`, 'DELETE')
        toast.success(`${dialog.member.fullName} dihapus.`)
      }} />}
    {dialog?.kind === 'password' && <AdminAccessDialog opensAdmin={starterRole(dialog.member.role) === 'admin'} onOpenChange={open => { if (!open) close() }} title={`Atur ulang kata sandi ${dialog.member.fullName}?`}
      effect="Ia keluar dari semua sesi dan masuk lagi dengan kata sandi sementara, lalu wajib menggantinya."
      action="Buat kata sandi sementara" onConfirm={async own => {
        const { password } = await request<{ password: string }>(`/api/admin/ruangtim/members/${dialog.member.id}/password`, 'POST', own)
        // The confirmation dialog closes after this resolves; open the next one on the following tick.
        setTimeout(() => setDialog({ kind: 'temporary', member: dialog.member, password }))
      }} />}
    {dialog?.kind === 'transfer' && <AdminAccessDialog opensAdmin={makesAdmin(dialog.member.role, 'owner')} onOpenChange={open => { if (!open) close() }} title={`Jadikan ${dialog.member.fullName} Super User?`}
      effect={`${dialog.member.fullName} menjadi satu-satunya Super User. Kamu menjadi Administrator dan tidak bisa membatalkannya sendiri.`}
      action="Serahkan Super User" destructive onConfirm={async own => {
        await request('/api/admin/ruangtim/transfer', 'POST', { userId: dialog.member.id, ...own })
        window.location.reload()
      }} />}
    {dialog?.kind === 'resend' && <AdminAccessDialog opensAdmin={makesAdmin(null, dialog.invitation.role)} onOpenChange={open => { if (!open) close() }} title={`Kirim ulang undangan ${dialog.invitation.email}?`}
      effect={`Tautan barunya membuka akun ${ROLE_LABELS[dialog.invitation.role]}. Tautan lama langsung berhenti berlaku.`}
      action="Kirim ulang" onConfirm={async own => {
        const invitation = await resendInvitation(me, dialog.invitation, own)
        setTimeout(() => setDialog({ kind: 'links', invitations: [invitation] }))
      }} />}
    {dialog?.kind === 'revoke' && <SensitiveDialog open onOpenChange={open => { if (!open) close() }} title={`Cabut undangan ${dialog.invitation.email}?`}
      effect="Tautannya langsung berhenti berlaku. Kamu bisa mengundang email ini lagi kapan saja."
      action="Cabut undangan" destructive onConfirm={async () => {
        await request(`/api/ruangtim/invitations/${dialog.invitation.id}`, 'DELETE')
        toast.success('Undangan dicabut.')
      }} />}
    <Dialog open={dialog?.kind === 'temporary' || dialog?.kind === 'links'} onOpenChange={open => { if (!open) close() }}>
      <DialogContent className="sm:max-w-lg">
        {dialog?.kind === 'temporary' && <>
          <DialogHeader><DialogTitle>Kata sandi sementara</DialogTitle>
            <DialogDescription>Berikan kepada {dialog.member.fullName}. Kata sandi ini hanya tampil sekarang.</DialogDescription></DialogHeader>
          <p className="rounded-md bg-muted px-3 py-2 text-center font-mono text-lg tracking-wider select-all">{dialog.password}</p>
          <DialogFooter><Button variant="outline" onClick={() => copy(dialog.password)}>Salin</Button><Button onClick={close}>Selesai</Button></DialogFooter>
        </>}
        {dialog?.kind === 'links' && <>
          <DialogHeader><DialogTitle>Tautan undangan baru</DialogTitle><DialogDescription>Tautan lama sudah tidak berlaku.</DialogDescription></DialogHeader>
          <IssuedLinks invitations={dialog.invitations} me={me} />
          <DialogFooter><Button onClick={close}>Selesai</Button></DialogFooter>
        </>}
      </DialogContent>
    </Dialog>
  </div>
}
