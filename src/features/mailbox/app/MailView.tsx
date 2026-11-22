/** @jsxImportSource react */
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Archive, ArchiveRestore, ArrowLeft, Download, Inbox, Paperclip, Star, Trash2, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import type { AliasList, EmailDetail, EmailPage, EmailSummary, Folder, MailCounts } from '@/features/mailbox/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { queryClient, request, type Workspace } from '@/ui/shared'
import { cn } from '@/ui/utils'

const FOLDERS: { folder: Folder; path: string; label: string }[] = [
  { folder: 'inbox', path: '/app/mail', label: 'Kotak masuk' },
  { folder: 'starred', path: '/app/mail/starred', label: 'Berbintang' },
  { folder: 'archive', path: '/app/mail/archive', label: 'Arsip' },
  { folder: 'trash', path: '/app/mail/trash', label: 'Sampah' },
]
const EMPTY: Record<Folder, string> = {
  inbox: 'Belum ada surat masuk.', starred: 'Belum ada surat berbintang.', archive: 'Arsip kosong.', trash: 'Sampah kosong.',
}

const full = new Intl.DateTimeFormat('id-ID', { dateStyle: 'full', timeStyle: 'short' })
const short = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' })
const time = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' })
function when(seconds: number) {
  const at = new Date(seconds * 1000)
  return at.toDateString() === new Date().toDateString() ? time.format(at) : short.format(at)
}
const sender = (email: EmailSummary) => email.from_name || email.from_address

/** The mail pages (`/app/mail`, its folders, and one alias): a list beside a reading pane; one at a time on a phone. */
export default function MailView({ folder, aliasId }: { folder: Folder; aliasId?: string }) {
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  const [params, setParams] = useSearchParams()
  const selected = params.get('m')
  const account = admin ? params.get('account') ?? 'me' : 'me'
  const navigate = useNavigate()

  // Every alias the caller reaches: the filter's choices, and the accounts an admin can pick.
  const { data: aliases } = useQuery<AliasList>({ queryKey: [`/api/mailbox/aliases?account=${admin ? 'all' : 'me'}`] })
  const { data: counts } = useQuery<MailCounts>({ queryKey: [`/api/mailbox/counts?account=${account}`] })
  const accounts = useMemo(() => [...new Map((aliases?.items ?? []).filter(a => a.user_id !== user.id).map(a => [a.user_id, a.owner])).entries()], [aliases, user.id])
  const aliasChoices = (aliases?.items ?? []).filter(a => account === 'all' || (account === 'me' ? a.user_id === user.id : String(a.user_id) === account))

  const query = new URLSearchParams({ folder, account, ...(aliasId ? { alias: aliasId } : {}) }).toString()
  const emails = useInfiniteQuery({
    queryKey: ['/api/mailbox/emails', query],
    queryFn: ({ pageParam }) => request<EmailPage>(`/api/mailbox/emails?${query}${pageParam ? `&cursor=${pageParam}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (page) => page.next ?? undefined,
  })
  const rows = emails.data?.pages.flatMap(page => page.items) ?? []

  const keep = (next: Record<string, string | null>) => setParams(current => {
    const merged = new URLSearchParams(current)
    for (const [key, value] of Object.entries(next)) value === null ? merged.delete(key) : merged.set(key, value)
    return merged
  }, { replace: true })
  const here = (path: string) => ({ pathname: path, search: account === 'me' ? '' : `?account=${account}` })

  return <div className="space-y-4">
    <PageHeader title="Surat" description={admin ? 'Surat yang masuk ke alamat Anda. Sebagai admin, Anda juga bisa membaca surat semua akun.' : 'Surat yang masuk ke alamat Anda.'}
      actions={<Button variant="outline" asChild><Link to="/app/aliases">Kelola alamat</Link></Button>} />

    <div className="flex flex-wrap items-center gap-2">
      <nav className="flex flex-wrap gap-1" aria-label="Folder">
        {FOLDERS.map(item => {
          const unread = counts?.folders[item.folder] ?? 0
          return <Button key={item.folder} variant={item.folder === folder && !aliasId ? 'secondary' : 'ghost'} size="sm" asChild>
            <Link to={here(item.path)}>{item.label}{unread > 0 && <Badge variant="default">{unread}</Badge>}</Link>
          </Button>
        })}
      </nav>
      <div className="ml-auto flex flex-wrap gap-2">
        {admin && <Select value={account} onValueChange={value => { keep({ account: value === 'me' ? null : value, m: null }); if (aliasId) navigate(here('/app/mail')) }}>
          <SelectTrigger size="sm" className="w-44" aria-label="Akun"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="me">Surat saya</SelectItem>
            <SelectItem value="all">Semua akun</SelectItem>
            {accounts.map(([id, name]) => <SelectItem key={id} value={String(id)}>{name}</SelectItem>)}
          </SelectContent>
        </Select>}
        <Select value={aliasId ?? 'all'} onValueChange={value => navigate(here(value === 'all' ? '/app/mail' : `/app/mail/alias/${value}`))}>
          <SelectTrigger size="sm" className="w-52" aria-label="Alamat"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Semua alamat</SelectItem>
            {aliasChoices.map(alias => <SelectItem key={alias.id} value={alias.id}>{alias.address}{(counts?.aliases[alias.id] ?? 0) > 0 ? ` (${counts?.aliases[alias.id]})` : ''}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
    </div>

    <div className="flex h-[calc(100svh-15rem)] min-h-96 overflow-hidden rounded-lg border">
      <section className={cn('flex min-w-0 flex-col border-r max-md:w-full md:w-[380px] md:shrink-0 lg:w-[420px]', selected && 'max-md:hidden')} aria-label="Daftar surat">
        {emails.error && <Alert variant="destructive" className="m-3"><AlertDescription>{emails.error.message}</AlertDescription></Alert>}
        <ul className="min-h-0 flex-1 divide-y overflow-auto">
          {emails.isPending && Array.from({ length: 6 }, (_, i) => <li key={i} className="space-y-2 p-3"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-4 w-2/3" /></li>)}
          {rows.map(email => <li key={email.id}>
            <button type="button" onClick={() => keep({ m: email.id })} aria-current={selected === email.id}
              className={cn('block w-full px-3 py-2.5 text-left hover:bg-accent/60', selected === email.id && 'bg-accent', !email.is_read && 'bg-primary/5')}>
              <span className="flex items-baseline gap-2">
                <span className={cn('min-w-0 flex-1 truncate text-sm', !email.is_read && 'font-semibold')}>{sender(email)}</span>
                {email.is_starred && <Star className="size-3.5 shrink-0 fill-warning text-warning" aria-label="Berbintang" />}
                {email.has_attachments && <Paperclip className="size-3.5 shrink-0 text-muted-foreground" aria-label="Ada lampiran" />}
                <time className="shrink-0 text-xs text-muted-foreground">{when(email.received_at)}</time>
              </span>
              <span className={cn('block truncate text-sm', !email.is_read && 'font-medium')}>{email.subject || '(tanpa subjek)'}</span>
              <span className="block truncate text-xs text-muted-foreground">{email.snippet}</span>
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">ke {email.alias}{account !== 'me' && ` · ${email.owner}`}</span>
            </button>
          </li>)}
          {emails.hasNextPage && <li className="p-3"><Button variant="outline" size="sm" className="w-full" disabled={emails.isFetchingNextPage} onClick={() => emails.fetchNextPage()}>Muat lebih banyak</Button></li>}
        </ul>
        {!emails.isPending && !rows.length && <EmptyState icon={Inbox} title={EMPTY[folder]} description={folder === 'inbox' ? 'Surat yang dikirim ke alamat Anda muncul di sini.' : undefined} className="m-4" />}
      </section>
      <section className={cn('flex min-w-0 flex-1 flex-col', !selected && 'max-md:hidden')} aria-label="Isi surat">
        {selected ? <EmailPane key={selected} id={selected} onClose={() => keep({ m: null })} />
          : <div className="m-auto p-6 text-center text-sm text-muted-foreground">Pilih surat untuk membacanya.</div>}
      </section>
    </div>
  </div>
}

function EmailPane({ id, onClose }: { id: string; onClose: () => void }) {
  const { user } = useOutletContext<Workspace>()
  const url = `/api/mailbox/emails/${id}`
  const { data: email, error } = useQuery<EmailDetail>({ queryKey: [url] })
  const [images, setImages] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Opening marks the email read for its owner: refresh the list and the counts once, not this email.
  useEffect(() => {
    if (email) void queryClient.invalidateQueries({ predicate: ({ queryKey }) => String(queryKey[0]).startsWith('/api/mailbox/') && queryKey[0] !== url })
  }, [email?.id, url])

  async function change(patch: Record<string, boolean>, leave = false) {
    try {
      await request(url, 'PATCH', patch)
      if (leave) onClose()
    } catch (failure) { toast.error((failure as Error).message) }
  }

  if (error) return <div className="m-auto max-w-sm space-y-3 p-6 text-center"><p className="text-sm text-muted-foreground">{error.message}</p><Button variant="outline" size="sm" onClick={onClose}>Kembali</Button></div>
  if (!email) return <div className="space-y-3 p-4"><Skeleton className="h-6 w-2/3" /><Skeleton className="h-4 w-1/3" /><Skeleton className="h-40 w-full" /></div>

  return <>
    <div className="flex flex-wrap items-center gap-1 border-b p-2">
      <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={onClose} aria-label="Kembali ke daftar"><ArrowLeft /></Button>
      <Button variant="ghost" size="icon-sm" onClick={() => change({ starred: !email.is_starred })} aria-label={email.is_starred ? 'Hapus bintang' : 'Beri bintang'} aria-pressed={email.is_starred}>
        <Star className={cn(email.is_starred && 'fill-warning text-warning')} /></Button>
      <Button variant="ghost" size="icon-sm" onClick={() => change({ archived: !email.is_archived }, true)} aria-label={email.is_archived ? 'Kembalikan ke kotak masuk' : 'Arsipkan'}>
        {email.is_archived ? <ArchiveRestore /> : <Archive />}</Button>
      {email.is_trashed
        ? <>
          <Button variant="ghost" size="sm" onClick={() => change({ trashed: false }, true)}><Undo2 />Pulihkan</Button>
          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setDeleting(true)}><Trash2 />Hapus permanen</Button>
        </>
        : <Button variant="ghost" size="icon-sm" onClick={() => change({ trashed: true }, true)} aria-label="Pindahkan ke sampah"><Trash2 /></Button>}
      <Button variant="ghost" size="sm" className="ml-auto" asChild><a href={`${url}/raw`} download><Download />.eml</a></Button>
    </div>
    <div className="space-y-1 border-b p-4">
      <h2 className="text-lg font-semibold break-words">{email.subject || '(tanpa subjek)'}</h2>
      <p className="text-sm"><span className="font-medium">{sender(email)}</span>{email.from_name && <span className="text-muted-foreground"> &lt;{email.from_address}&gt;</span>}</p>
      <p className="text-xs text-muted-foreground">ke {email.to_address} · {full.format(new Date(email.received_at * 1000))}{email.user_id !== user.id && ` · milik ${email.owner}`}</p>
      {email.attachments.length > 0 && <ul className="flex flex-wrap gap-2 pt-2">
        {email.attachments.map(file => <li key={file.id}><Button variant="outline" size="xs" asChild>
          <a href={`/api/mailbox/attachments/${file.id}`} download><Paperclip />{file.filename}</a></Button></li>)}
      </ul>}
    </div>
    {email.has_html && email.blocked_images > 0 && !images && <div className="flex items-center gap-2 border-b bg-muted/50 px-4 py-2 text-xs text-muted-foreground">
      <span className="flex-1">Gambar dari luar diblokir ({email.blocked_images}) agar pengirim tidak tahu surat ini dibuka.</span>
      <Button variant="outline" size="xs" onClick={() => setImages(true)}>Tampilkan gambar</Button>
    </div>}
    {/* The body is hostile: its own origin, no scripts (the CSP on the response and this sandbox). Links need popups to open in a tab. */}
    {email.has_html
      ? <iframe key={String(images)} title="Isi surat" src={`${url}/body${images ? '?images=1' : ''}`} sandbox="allow-popups allow-popups-to-escape-sandbox" className="min-h-0 w-full flex-1 bg-white" />
      : <pre className="min-h-0 flex-1 overflow-auto p-4 font-sans text-sm break-words whitespace-pre-wrap">{email.body_text || '(surat kosong)'}</pre>}
    <ConfirmDialog open={deleting} onOpenChange={setDeleting} destructive confirmLabel="Hapus permanen" title="Hapus surat ini selamanya?"
      description="Surat, lampiran, dan file .eml aslinya dihapus dari penyimpanan. Tindakan ini tidak bisa dibatalkan."
      onConfirm={async () => { await request(url, 'DELETE'); toast.success('Surat dihapus.'); onClose() }} />
  </>
}
