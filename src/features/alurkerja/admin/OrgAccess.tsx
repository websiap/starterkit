/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import {
  ORG_ROLES,
  ORG_ROLE_LABELS,
  type OrgGroup,
  type OrgMember,
  type OrgRole,
} from '@/features/alurkerja/contract'
import { OwnPasswordField, useConfirmsAdminChanges } from '@/features/auth/admin/OwnPassword'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { FormSheet } from '@/ui/FormSheet'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'

const ROLE_BADGE: Record<OrgRole, 'default' | 'secondary' | 'outline'> = {
  admin: 'default',
  builder: 'secondary',
  user: 'outline',
  guest: 'outline',
}

export default function OrgAccess() {
  const qc = useQueryClient()
  const { data: members, error: membersErr } = useQuery<OrgMember[]>({ queryKey: ['/api/admin/alurkerja/members'] })
  const { data: groups, error: groupsErr } = useQuery<OrgGroup[]>({ queryKey: ['/api/admin/alurkerja/groups'] })

  const [busyMember, setBusyMember] = useState<number | null>(null)
  const confirmsAdmin = useConfirmsAdminChanges()
  const [newAdmin, setNewAdmin] = useState<OrgMember | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [editingGroup, setEditingGroup] = useState<OrgGroup | null>(null)
  const [groupName, setGroupName] = useState('')
  const [groupDesc, setGroupDesc] = useState('')
  const [groupMembers, setGroupMembers] = useState<number[]>([])
  const [savingGroup, setSavingGroup] = useState(false)
  const [deletingGroup, setDeletingGroup] = useState<OrgGroup | null>(null)

  const dirty = editingGroup
    ? groupName !== editingGroup.name
      || groupDesc !== editingGroup.description
      || JSON.stringify([...groupMembers].sort()) !== JSON.stringify([...editingGroup.memberIds].sort())
    : groupName.trim().length > 0 || groupDesc.trim().length > 0 || groupMembers.length > 0

  function openNewGroup() {
    setEditingGroup(null)
    setGroupName('')
    setGroupDesc('')
    setGroupMembers([])
    setSheetOpen(true)
  }

  function openEditGroup(group: OrgGroup) {
    setEditingGroup(group)
    setGroupName(group.name)
    setGroupDesc(group.description)
    setGroupMembers([...group.memberIds])
    setSheetOpen(true)
  }

  function toggleMemberInGroup(userId: number) {
    setGroupMembers((prev) => (prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]))
  }

  async function saveRole(member: OrgMember, orgRole: OrgRole, more: object = {}) {
    await request(`/api/admin/alurkerja/members/${member.id}`, 'PATCH', { orgRole, ...more })
    toast.success(`Peran ${member.displayName || member.username} diubah menjadi ${ORG_ROLE_LABELS[orgRole]}.`)
    await qc.invalidateQueries({ queryKey: ['/api/admin/alurkerja/members'] })
  }

  async function changeRole(member: OrgMember, orgRole: OrgRole) {
    if (member.orgRole === orgRole) return
    if (orgRole === 'admin' && confirmsAdmin) return setNewAdmin(member)
    setBusyMember(member.id)
    try {
      await saveRole(member, orgRole)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah peran.')
    } finally {
      setBusyMember(null)
    }
  }

  async function saveGroup() {
    setSavingGroup(true)
    try {
      const payload = { name: groupName, description: groupDesc, memberIds: groupMembers }
      if (editingGroup) {
        await request(`/api/admin/alurkerja/groups/${editingGroup.id}`, 'PUT', payload)
        toast.success('Grup diperbarui.')
      } else {
        await request('/api/admin/alurkerja/groups', 'POST', payload)
        toast.success('Grup dibuat.')
      }
      setSheetOpen(false)
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['/api/admin/alurkerja/groups'] }),
        qc.invalidateQueries({ queryKey: ['/api/admin/alurkerja/members'] }),
      ])
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan grup.')
    } finally {
      setSavingGroup(false)
    }
  }

  async function confirmDeleteGroup() {
    if (!deletingGroup) return
    await request(`/api/admin/alurkerja/groups/${deletingGroup.id}`, 'DELETE')
    toast.success('Grup dihapus.')
    setDeletingGroup(null)
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['/api/admin/alurkerja/groups'] }),
      qc.invalidateQueries({ queryKey: ['/api/admin/alurkerja/members'] }),
    ])
  }

  const groupNameById = new Map((groups ?? []).map((g) => [g.id, g.name]))
  const error = membersErr?.message || groupsErr?.message

  return (
    <div className="space-y-6">
      <PageHeader
        title="Peran & Grup"
        description="Atur peran organisasi (Admin, Penyusun, Anggota, Tamu) dan grup tim untuk penugasan alur kerja."
        actions={
          <Button onClick={openNewGroup}>
            <Plus />
            Buat grup
          </Button>
        }
      />

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Tabs defaultValue="members" className="space-y-4">
        <TabsList>
          <TabsTrigger value="members">Peran Anggota ({members?.length ?? 0})</TabsTrigger>
          <TabsTrigger value="groups">Grup ({groups?.length ?? 0})</TabsTrigger>
        </TabsList>

        <TabsContent value="members" className="space-y-3">
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="px-4 py-3 font-medium">Anggota</th>
                  <th className="px-4 py-3 font-medium">Grup</th>
                  <th className="px-4 py-3 font-medium">Peran</th>
                </tr>
              </thead>
              <tbody>
                {(members ?? []).map((member) => (
                  <tr key={member.id} className="border-b last:border-0">
                    <td className="px-4 py-3">
                      <div className="font-medium">{member.displayName || member.username}</div>
                      <div className="text-xs text-muted-foreground">
                        {member.email || member.username}
                        {!member.active ? ' · Nonaktif' : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {member.groupIds.length
                          ? member.groupIds.map((gid) => (
                              <Badge key={gid} variant="outline">{groupNameById.get(gid) ?? `#${gid}`}</Badge>
                            ))
                          : <span className="text-xs text-muted-foreground">–</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Peran untuk ${member.username}`}
                          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                          disabled={busyMember === member.id}
                          value={member.orgRole}
                          onChange={(e) => void changeRole(member, e.target.value as OrgRole)}
                        >
                          {ORG_ROLES.map((role) => (
                            <option key={role} value={role}>{ORG_ROLE_LABELS[role]}</option>
                          ))}
                        </select>
                        <Badge variant={ROLE_BADGE[member.orgRole]}>{ORG_ROLE_LABELS[member.orgRole]}</Badge>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">
            Bila seseorang dijadikan Admin atau berhenti menjadi Admin, orang itu harus masuk lagi.
          </p>
        </TabsContent>

        <TabsContent value="groups" className="space-y-3">
          {groups && groups.length === 0 ? (
            <EmptyState
              icon={Users}
              title="Belum ada grup"
              description="Buat grup tim (misalnya HR & GA, IT Support, atau Manajemen) agar penugasan tugas lebih cepat."
              action={<Button onClick={openNewGroup}><Plus />Buat grup pertama</Button>}
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="px-4 py-3 font-medium">Nama grup</th>
                    <th className="px-4 py-3 font-medium">Anggota</th>
                    <th className="px-4 py-3 text-right font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {(groups ?? []).map((group) => (
                    <tr key={group.id} className="border-b last:border-0">
                      <td className="px-4 py-3">
                        <div className="font-medium">{group.name}</div>
                        {group.description && <div className="text-xs text-muted-foreground">{group.description}</div>}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="secondary">{group.memberIds.length} anggota</Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex gap-2">
                          <Button variant="outline" size="sm" onClick={() => openEditGroup(group)}>Ubah</Button>
                          <Button variant="ghost" size="icon" aria-label={`Hapus grup ${group.name}`} onClick={() => setDeletingGroup(group)}>
                            <Trash2 className="size-4 text-destructive" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <FormSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title={editingGroup ? 'Ubah grup' : 'Buat grup baru'}
        description="Grup dipakai untuk penugasan peran dan persetujuan di alur kerja."
        dirty={dirty}
        busy={savingGroup}
        onSubmit={() => void saveGroup()}
      >
        <div className="space-y-2">
          <Label htmlFor="ak-group-name">Nama grup</Label>
          <Input
            id="ak-group-name"
            value={groupName}
            maxLength={80}
            placeholder="Mis. HR & GA"
            onChange={(e) => setGroupName(e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="ak-group-desc">Deskripsi (opsional)</Label>
          <Textarea
            id="ak-group-desc"
            value={groupDesc}
            maxLength={300}
            placeholder="Keterangan singkat tanggung jawab grup"
            onChange={(e) => setGroupDesc(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label>Anggota grup</Label>
          <div className="max-h-60 space-y-2 overflow-y-auto rounded-lg border p-3">
            {(members ?? []).map((member) => {
              const checked = groupMembers.includes(member.id)
              return (
                <label key={member.id} className="flex cursor-pointer items-center gap-2.5 text-sm">
                  <Checkbox checked={checked} onCheckedChange={() => toggleMemberInGroup(member.id)} />
                  <span className="flex-1 truncate">{member.displayName || member.username}</span>
                  <span className="text-xs text-muted-foreground">{ORG_ROLE_LABELS[member.orgRole]}</span>
                </label>
              )
            })}
          </div>
        </div>
      </FormSheet>

      {newAdmin && (
        <FormDialog
          title={`Jadikan ${newAdmin.displayName || newAdmin.username} Admin?`}
          description="Orang ini bisa mengelola pengguna dan pengaturan aplikasi, dan melihat semua pekerjaan organisasi. Orang ini harus masuk lagi."
          submit="Jadikan Admin"
          busyLabel="Menyimpan…"
          onClose={() => setNewAdmin(null)}
          onSubmit={async (data) => {
            await saveRole(newAdmin, 'admin', { current_password: data.get('current_password') })
            setNewAdmin(null)
          }}
        >
          <OwnPasswordField />
        </FormDialog>
      )}

      <ConfirmDialog
        open={deletingGroup !== null}
        onOpenChange={(open) => !open && setDeletingGroup(null)}
        title={`Hapus grup "${deletingGroup?.name ?? ''}"?`}
        description="Anggota tetap aktif di organisasi, hanya keanggotaan di grup ini yang dihapus."
        confirmLabel="Hapus grup"
        destructive
        onConfirm={confirmDeleteGroup}
      />
    </div>
  )
}
