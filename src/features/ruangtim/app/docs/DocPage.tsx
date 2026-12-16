/** @jsxImportSource react */
// One document: read it, or edit its title and body (each save keeps the previous version for 30 days), its
// attachments, then the shared footer (Cheers · Komentar · Dilihat oleh). Versions can be viewed and restored.
import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Archive, ArchiveRestore, ChevronRight, History, Lock, LockOpen, MoreHorizontal, Pencil, ShieldCheck } from 'lucide-react'
import { ItemAccessDialog } from '../ItemAccess'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { useQuery } from '@tanstack/react-query'
import { can } from '../../access'
import type { Me, Room } from '../../contract'
import { COMM_LIMITS, type DocDetail, type DocVersion } from '../../contract-comm'
import type { RichDoc } from '../../richtext'
import { Attachments, Cheers, Comments, Section } from '../card/CardParts'
import { docKey, quietPost, useCommentsOf, useDoc } from '../comm'
import { SensitiveDialog } from '../feedback'
import { dateTimeFormat, relativeTime } from '../format'
import { PersonAvatar } from '../people'
import { RichEditor, RichView } from '../RichText'
import { RoomWorkspace } from '../RoomWorkspace'
import { write } from '../write'
import { act } from '../tasks'

function Versions({ doc, me, open, onOpenChange, onRestore }: { doc: DocDetail; me: Me; open: boolean; onOpenChange: (open: boolean) => void; onRestore: (version: { title: string; body: RichDoc | null }) => void }) {
  const { data: versions } = useQuery<DocVersion[]>({ queryKey: [`${docKey(doc.id)}/versions`], enabled: open })
  const [chosen, setChosen] = useState<number | null>(null)
  const { data: version } = useQuery<{ title: string; body: RichDoc | null; savedAt: number }>({ queryKey: [`${docKey(doc.id)}/versions/${chosen}`], enabled: open && !!chosen })
  useEffect(() => { if (!open) setChosen(null) }, [open])
  const format = dateTimeFormat(me.company.timeZone)
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader><DialogTitle>Riwayat versi</DialogTitle><DialogDescription>Setiap simpan menyimpan versi sebelumnya selama {COMM_LIMITS.versionDays} hari (paling banyak {COMM_LIMITS.docVersions}).</DialogDescription></DialogHeader>
      <div className="grid gap-4 sm:grid-cols-[14rem_1fr]">
        <ul className="space-y-1">
          {versions && !versions.length && <li className="text-sm text-muted-foreground">Belum ada versi sebelumnya.</li>}
          {versions?.map(item => <li key={item.id}><button type="button" onClick={() => setChosen(item.id)} aria-pressed={chosen === item.id}
            className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent aria-pressed:bg-accent">
            <span className="block font-medium">{format.format(item.savedAt)}</span><span className="block truncate text-xs text-muted-foreground">{item.savedBy ?? 'Mantan anggota'} · {item.title}</span>
          </button></li>)}
        </ul>
        <div className="min-h-40 rounded-md border p-3">
          {!chosen ? <p className="text-sm text-muted-foreground">Pilih versi untuk melihat isinya.</p>
            : !version ? <div className="h-20" role="status" aria-label="Memuat" />
            : <div className="space-y-2"><p className="font-medium">{version.title}</p><RichView doc={version.body} /></div>}
        </div>
      </div>
      {doc.allowed.edit && <DialogFooter><Button disabled={!version} onClick={() => { if (version) { onRestore(version); onOpenChange(false) } }}>Pulihkan versi ini</Button></DialogFooter>}
    </DialogContent>
  </Dialog>
}

function SeenBy({ doc }: { doc: DocDetail }) {
  return <Popover>
    <PopoverTrigger asChild><Button variant="outline" size="sm">Dilihat oleh {doc.seenBy.length}</Button></PopoverTrigger>
    <PopoverContent align="end" className="w-64 p-2">
      <ul className="max-h-64 space-y-1 overflow-y-auto">{doc.seenBy.map(seen => <li key={seen.id} className="flex items-center gap-2 px-1 text-sm">
        <PersonAvatar id={seen.id} name={seen.fullName} className="size-6" /><span className="flex-1 truncate">{seen.fullName}</span><span className="text-xs text-muted-foreground">{relativeTime(seen.at)}</span>
      </li>)}</ul>
    </PopoverContent>
  </Popover>
}

function Doc({ docId, room, me }: { docId: number; room: Room; me: Me }) {
  const { data: doc, error } = useDoc(docId)
  const [params, setParams] = useSearchParams()
  const editing = params.get('ubah') === '1' && !!doc?.allowed.edit
  const setEditing = (on: boolean) => setParams(current => { const next = new URLSearchParams(current); if (on) next.set('ubah', '1'); else next.delete('ubah'); return next }, { replace: true })
  const [title, setTitle] = useState('')
  const [body, setBody] = useState<RichDoc | null>(null)
  const [editorKey, setEditorKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const [history, setHistory] = useState(false)
  const [secretChange, setSecretChange] = useState(false)
  const [access, setAccess] = useState(false)
  const commentsPath = `${docKey(docId)}/comments`
  const { data: comments = [] } = useCommentsOf(commentsPath)
  useEffect(() => { quietPost(`${docKey(docId)}/seen`) }, [docId])
  useEffect(() => { if (doc && editing) { setTitle(doc.title); setBody(doc.body); setEditorKey(key => key + 1) } }, [editing, doc?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!doc) return <div className="h-40" role="status" aria-label="Memuat" />
  const people = room.members.map(member => ({ id: member.id, fullName: member.fullName }))
  const base = `/app/ruang/${room.id}/dokumen`

  async function save(next = { title, body }) {
    if (submitting.current) return
    if (!next.title.trim()) { toast.error('Judul wajib diisi.'); return }
    const origin = window.location.href
    submitting.current = true
    setBusy(true)
    try {
      await write(docKey(docId), 'PATCH', { title: next.title, body: next.body })
      if (!mounted.current || window.location.href !== origin) return
      toast.success('Dokumen disimpan.')
      setEditing(false)
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan.') }
    finally { submitting.current = false; if (mounted.current) setBusy(false) }
  }
  const change = (patch: Record<string, unknown>, message: string) => void act(docKey(docId), 'PATCH', patch, message)

  return <article className="max-w-3xl space-y-6">
    <nav aria-label="Lokasi dokumen" className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
      <Link to={base} className="hover:text-foreground">Dokumen & File</Link>
      {doc.path.map(step => <span key={step.id} className="flex items-center gap-1"><ChevronRight className="size-3.5" /><Link to={`${base}/f/${step.id}`} className="hover:text-foreground">{step.name}</Link></span>)}
    </nav>
    {doc.archived && <Alert><Archive className="size-4" /><AlertDescription>Dokumen ini diarsipkan.</AlertDescription></Alert>}
    {editing
      ? <div className="space-y-3" aria-busy={busy}>
        <fieldset disabled={busy} inert={busy} className="space-y-3">
        <Input value={title} onChange={event => setTitle(event.target.value)} maxLength={COMM_LIMITS.docTitle} aria-label="Judul dokumen" className="h-11 text-lg font-semibold" />
        <RichEditor key={editorKey} initial={body} people={people} placeholder="Tulis isi dokumen… (@ untuk menyebut)" onChange={setBody} onSubmit={value => void save({ title, body: value })} className="min-h-72" autoFocus />
        </fieldset>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void save()} disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
          <Button variant="ghost" disabled={busy} onClick={() => setEditing(false)}>Batal</Button>
          <span className="text-xs text-muted-foreground">Ctrl+Enter untuk menyimpan. Versi sebelumnya tetap tersimpan.</span>
        </div>
      </div>
      : <div className="space-y-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">{doc.secret && <Lock className="size-4 text-muted-foreground" aria-label="Rahasia" />}{doc.title}</h2>
            <p className="text-sm text-muted-foreground">{doc.author?.fullName ?? 'Mantan anggota'} · diubah {relativeTime(doc.updatedAt)}{doc.updatedBy ? ` oleh ${doc.updatedBy}` : ''}</p>
          </div>
          {doc.allowed.edit && !doc.archived && <Button variant="outline" onClick={() => setEditing(true)}><Pencil />Ubah</Button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Aksi dokumen"><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setHistory(true)}><History />Riwayat versi</DropdownMenuItem>
              {doc.allowed.edit && <>
                <DropdownMenuItem onSelect={() => setAccess(true)}><ShieldCheck />Peran khusus</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setSecretChange(true)}>{doc.secret ? <><LockOpen />Jadikan publik</> : <><Lock />Rahasiakan</>}</DropdownMenuItem>
                <DropdownMenuSeparator />
                {doc.archived
                  ? <DropdownMenuItem onSelect={() => change({ archived: false }, 'Dokumen dipulihkan.')}><ArchiveRestore />Pulihkan</DropdownMenuItem>
                  : <DropdownMenuItem onSelect={() => change({ archived: true }, 'Dokumen diarsipkan.')}><Archive />Arsipkan</DropdownMenuItem>}
              </>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {doc.body ? <RichView doc={doc.body} className="text-[15px]" /> : <p className="text-sm text-muted-foreground">Dokumen ini masih kosong.{doc.allowed.edit ? ' Tekan Ubah untuk menulis.' : ''}</p>}
      </div>}
    {(doc.files.length > 0 || doc.allowed.edit) && <Section title="Lampiran">
      <Attachments files={doc.files} archived={room.archived} canEdit={doc.allowed.edit} meId={me.id} leader={can(room.myRole, 'item.edit')} targetType="doc" targetId={doc.id} where="dokumen ini" />
    </Section>}
    <div className="flex flex-wrap items-center gap-2 border-t pt-4">
      <Cheers target="doc" id={doc.id} cheers={doc.cheers} disabled={!doc.allowed.comment} />
      <span className="flex-1" />
      <SeenBy doc={doc} />
    </div>
    <Section title={`Komentar (${comments.length})`}>
      <Comments path={commentsPath} comments={comments} people={people} canComment={doc.allowed.comment} empty="Belum ada komentar. Beri masukan di sini." />
    </Section>
    <Versions doc={doc} me={me} open={history} onOpenChange={setHistory} onRestore={version => void save({ title: version.title, body: version.body })} />
    <ItemAccessDialog type="doc" id={doc.id} open={access} onOpenChange={setAccess} />
    <SensitiveDialog open={secretChange} onOpenChange={setSecretChange} title={doc.secret ? 'Jadikan dokumen publik?' : 'Rahasiakan dokumen?'}
      effect={doc.secret ? `Semua anggota ${room.name} akan bisa melihat dokumen ini.` : 'Dokumen ini hanya akan terlihat oleh pembuatnya dan Administrator.'}
      action={doc.secret ? 'Jadikan publik' : 'Rahasiakan dokumen'}
      onConfirm={async () => { if (await act(docKey(doc.id), 'PATCH', { secret: !doc.secret })) toast.success(doc.secret ? 'Dokumen kini publik.' : 'Dokumen dirahasiakan.'); setSecretChange(false) }} />
  </article>
}

export default function DocPage() {
  const docId = Number(useParams().docId)
  return <RoomWorkspace>{(room, me) => <Doc key={docId} docId={docId} room={room} me={me} />}</RoomWorkspace>
}
