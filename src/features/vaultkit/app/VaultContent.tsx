/** @jsxImportSource react */
// The open vault: the list with its search and filters, and the item, form, and folder panels over it. What is typed in
// the search and which item is open stay in this component, never in the URL.
import { useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react'
import { AtSign, CircleHelp, Copy, CreditCard, FileUp, FolderCog, IdCard, KeyRound, NotebookText, Pencil, Plus, RefreshCw, RotateCcw, Search, ShieldCheck, Star, Terminal, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DetailDrawer } from '@/ui/DetailDrawer'
import { EmptyState } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { copyText } from './copy'
import { Folders } from './Folders'
import { ItemDetail } from './ItemDetail'
import { ItemForm, newForm } from './ItemForm'
import { CARD, filterItems, IDENTITY, kindLabel, KINDS, LOGIN, NOTE, openDetail, SSH, trashDaysLeft, type Detail, type Filter, type Form, type Item, type RawCipher } from './items'
import { AUTOLOCK_MINUTES, autolockMinutes, deleteItem, moveItem, reload, setAutolockMinutes, type OpenVault } from './session'
import { parseTotp, totpCode } from './totp'
import { Reprompt } from './Unlock'

const ICONS: Record<number, typeof KeyRound> = { [LOGIN]: KeyRound, [NOTE]: NotebookText, [CARD]: CreditCard, [IDENTITY]: IdCard, [SSH]: Terminal }
const CREATABLE = [LOGIN, NOTE, CARD, IDENTITY]
const PAGE = 100
/** Older than this when the person comes back to the tab, the list is fetched again. */
const FRESH_MS = 60_000
const ALL = 'all'
const EVERYTHING: Filter = { query: '', type: null, folder: null, favorite: false, trash: false }
const message = (error: unknown) => error instanceof Error ? error.message : 'Gagal. Coba lagi.'

type Editing = { raw: RawCipher | null; form: Form; extras: boolean }

export function VaultContent({ vault }: { vault: OpenVault }) {
  const [filter, setFilter] = useState(EVERYTHING)
  const [limit, setLimit] = useState(PAGE)
  const [asking, setAsking] = useState<string | null>(null) // an item that wants the master password again
  const [viewing, setViewing] = useState<string | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [deleting, setDeleting] = useState<Item | null>(null)
  const [managingFolders, setManagingFolders] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  // A folder deleted here or elsewhere no longer filters.
  const folder = filter.folder === 'none' || vault.folders.some(({ id }) => id === filter.folder) ? filter.folder : null
  const shown = useMemo(() => filterItems(vault.items, { ...filter, folder }), [vault.items, filter, folder])
  const narrow = (change: Partial<Filter>) => { setFilter(current => ({ ...current, ...change })); setLimit(PAGE) }
  const filtered = filter.query !== '' || filter.type !== null || folder !== null || filter.favorite
  const viewed = vault.items.find(item => item.raw.id === viewing) ?? null
  const trashed = vault.items.filter(item => item.raw.deletedDate !== null).length
  const folderName = (id: string | null) => vault.folders.find(folder => folder.id === id)?.name ?? null

  // The panels have no Radix trigger, so closing one would leave a keyboard user at the top of the page: go back to
  // the row or button used last in the page itself (React also reports events from inside the panels; those are skipped).
  const search = useRef<HTMLInputElement>(null)
  const last = useRef<HTMLElement | null>(null)
  const remember = (event: SyntheticEvent<HTMLElement>) => {
    const control = (event.target as Element).closest('button')
    if (control && event.currentTarget.contains(control)) last.current = control
  }
  const panel = asking !== null || viewed !== null || editing !== null || managingFolders
  useEffect(() => {
    if (!panel) return
    return () => { setTimeout(() => (last.current?.isConnected ? last.current : search.current)?.focus()) }
  }, [panel])

  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible' && Date.now() - vault.loadedAt > FRESH_MS) reload().catch(() => { /* the list on screen stays; the button says why */ }) }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [vault.loadedAt])

  async function refresh() {
    setRefreshing(true)
    try { await reload(); toast.success('Daftar sudah yang terbaru.') } catch (error) { toast.error(message(error)) }
    setRefreshing(false)
  }

  const open = (item: Item) => item.raw.reprompt ? setAsking(item.raw.id) : setViewing(item.raw.id)

  async function trash(item: Item) {
    try {
      await moveItem(item.raw.id, 'trash')
      setViewing(null)
      toast.success(`“${item.name}” dipindahkan ke sampah.`, { action: { label: 'Urungkan', onClick: () => void restore(item) } })
    } catch (error) { toast.error(message(error)) }
  }
  async function restore(item: Item) {
    try { await moveItem(item.raw.id, 'restore'); setViewing(null); toast.success(`“${item.name}” dipulihkan.`) } catch (error) { toast.error(message(error)) }
  }
  /** Copies one value of a login without opening it. */
  async function quickCopy(item: Item, key: 'username' | 'password' | 'totp', label: string) {
    try {
      const { form } = await openDetail(item.raw, vault.key)
      let value = form.values[key] ?? ''
      if (key === 'totp' && value) {
        const totp = parseTotp(value)
        if (!totp) return void toast.error('Kunci autentikator item ini tidak bisa dibaca.')
        value = (await totpCode(totp, Date.now())).code
      }
      if (value) await copyText(value, label)
      else toast.error(`Item ini tidak punya ${label.toLowerCase()}.`)
    } catch (error) { toast.error(message(error)) }
  }
  /** After a refused save: the newest version in the form, or nothing when it cannot be edited any more. */
  async function editNewest(id: string) {
    const item = (await reload()).items.find(item => item.raw.id === id)
    const detail = item && !item.problem && !item.raw.deletedDate ? await openDetail(item.raw, vault.key) : null
    if (item && detail && !detail.locked) return setEditing(edit(item.raw, detail))
    setEditing(null)
    toast.error('Item ini sudah dihapus atau tidak bisa diedit lagi di web.')
  }

  return <div className="space-y-4" onFocusCapture={remember} onClickCapture={remember}>
    <div className="flex flex-wrap gap-2">
      <div className="relative min-w-0 flex-1 basis-56">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input ref={search} type="search" aria-label="Cari item" placeholder="Cari nama, pengguna, atau situs" value={filter.query} onChange={event => narrow({ query: event.target.value })} autoComplete="off" data-1p-ignore data-bwignore className="pl-9" />
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button><Plus /> Tambah item</Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {CREATABLE.map(type => { const Icon = ICONS[type]!; return <DropdownMenuItem key={type} onSelect={() => setEditing({ raw: null, form: newForm(type, folder === 'none' ? null : folder), extras: false })}><Icon /> {KINDS[type]!.label}</DropdownMenuItem> })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <Select value={filter.type === null ? ALL : String(filter.type)} onValueChange={value => narrow({ type: value === ALL ? null : value === 'other' ? 'other' : Number(value) })}>
        <SelectTrigger aria-label="Jenis item" size="sm"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value={ALL}>Semua jenis</SelectItem>{Object.entries(KINDS).map(([type, kind]) => <SelectItem key={type} value={type}>{kind.label}</SelectItem>)}<SelectItem value="other">Jenis lain</SelectItem></SelectContent>
      </Select>
      <Select value={folder ?? ALL} onValueChange={value => narrow({ folder: value === ALL ? null : value })}>
        <SelectTrigger aria-label="Folder" size="sm" className="max-w-48"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value={ALL}>Semua folder</SelectItem><SelectItem value="none">Tanpa folder</SelectItem>{vault.folders.map(folder => <SelectItem key={folder.id} value={folder.id}>{folder.name}</SelectItem>)}</SelectContent>
      </Select>
      <Button type="button" size="sm" variant={filter.favorite ? 'default' : 'outline'} aria-pressed={filter.favorite} onClick={() => narrow({ favorite: !filter.favorite })}><Star /> Favorit</Button>
      <Button type="button" size="sm" variant={filter.trash ? 'default' : 'outline'} aria-pressed={filter.trash} onClick={() => narrow({ trash: !filter.trash })}><Trash2 /> Sampah{trashed > 0 && ` (${trashed})`}</Button>
      <div className="ml-auto flex gap-1">
        <Button type="button" size="sm" variant="ghost" onClick={() => setManagingFolders(true)}><FolderCog /> Folder</Button>
        <Button type="button" size="icon" variant="ghost" className="size-8" aria-label="Muat ulang daftar" disabled={refreshing} onClick={() => void refresh()}><RefreshCw className={refreshing ? 'animate-spin' : undefined} /></Button>
      </div>
    </div>

    <p className="text-sm text-muted-foreground" role="status">{shown.length} item{filter.trash ? ' di sampah. Item dihapus permanen setelah 30 hari di sini.' : ''}</p>
    {shown.length === 0
      ? filtered ? <EmptyState icon={Search} title="Tidak ada item yang cocok" description="Ubah kata pencarian atau saringannya." action={<Button type="button" variant="outline" onClick={() => narrow({ ...EVERYTHING, trash: filter.trash })}>Hapus saringan</Button>} />
        : filter.trash ? <EmptyState icon={Trash2} title="Sampah kosong" description="Item yang Anda hapus disimpan di sini selama 30 hari, jadi masih bisa dipulihkan." />
          : <EmptyState icon={KeyRound} title="Brankas masih kosong" description="Simpan kata sandi pertama Anda, atau impor dari Chrome atau Bitwarden." action={<div className="flex flex-wrap justify-center gap-2"><Button type="button" onClick={() => setEditing({ raw: null, form: newForm(LOGIN, null), extras: false })}><Plus /> Tambah login</Button><Button asChild variant="outline"><Link to="/app/import"><FileUp /> Impor data</Link></Button></div>} />
      : <ul className="divide-y rounded-lg border">
        {shown.slice(0, limit).map(item => {
          const Icon = ICONS[item.raw.type] ?? CircleHelp
          const quick = !item.problem && !item.raw.reprompt && !item.raw.deletedDate && item.raw.type === LOGIN
          return <li key={item.raw.id} className="flex items-center pr-2">
            <button type="button" onClick={() => open(item)} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-3 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
              <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2"><span className="truncate text-sm font-medium">{item.name}</span>{item.raw.favorite && <><Star className="size-3.5 shrink-0 fill-current text-amber-500" aria-hidden /><span className="sr-only">Favorit</span></>}</span>
                <span className="block truncate text-xs text-muted-foreground">{item.raw.deletedDate ? trashText(item.raw.deletedDate) : item.username || kindLabel(item.raw)}</span>
              </span>
              {item.problem && <Badge variant="outline">Tidak terbaca</Badge>}
            </button>
            <RowActions label={`Aksi untuk ${item.name}`} actions={[
              { label: 'Salin nama pengguna', icon: AtSign, hidden: !quick || !item.username, onSelect: () => void quickCopy(item, 'username', 'Nama pengguna') },
              { label: 'Salin kata sandi', icon: Copy, hidden: !quick, onSelect: () => void quickCopy(item, 'password', 'Kata sandi') },
              { label: 'Salin kode autentikator', icon: ShieldCheck, hidden: !quick || !(item.raw.login as { totp?: unknown } | null)?.totp, onSelect: () => void quickCopy(item, 'totp', 'Kode autentikator') },
              { label: 'Pindahkan ke sampah', icon: Trash2, hidden: item.raw.deletedDate !== null, onSelect: () => void trash(item) },
              { label: 'Pulihkan', icon: RotateCcw, hidden: item.raw.deletedDate === null, onSelect: () => void restore(item) },
            ]} danger={[{ label: 'Hapus permanen', icon: Trash2, hidden: item.raw.deletedDate === null, onSelect: () => setDeleting(item) }]} />
          </li>
        })}
      </ul>}
    {shown.length > limit && <Button type="button" variant="outline" className="w-full" onClick={() => setLimit(limit + PAGE)}>Tampilkan lebih banyak ({shown.length - limit} lagi)</Button>}
    <Autolock />

    <Reprompt open={asking !== null} onClose={() => setAsking(null)} onPassed={() => { setViewing(asking); setAsking(null) }} />
    {viewed && !editing && <ItemDrawer key={viewed.raw.id} item={viewed} vault={vault} folder={folderName(viewed.raw.folderId)} onClose={() => setViewing(null)}
      onEdit={detail => setEditing(edit(viewed.raw, detail))} onTrash={() => void trash(viewed)} onRestore={() => void restore(viewed)} onDelete={() => setDeleting(viewed)} />}
    {editing && <ItemForm key={editing.raw ? `${editing.raw.id} ${editing.raw.revisionDate}` : 'new'} raw={editing.raw} initial={editing.form} folders={vault.folders} passkeysOrFields={editing.extras}
      onClose={() => setEditing(null)} onSaved={() => setEditing(null)} onReload={() => editNewest(editing.raw!.id)} />}
    <ConfirmDialog open={!!deleting} onOpenChange={next => { if (!next) setDeleting(null) }} destructive title={`Hapus “${deleting?.name ?? ''}” selamanya?`} description="Item ini tidak bisa dipulihkan lagi, juga dari aplikasi Bitwarden." confirmLabel="Hapus permanen"
      onConfirm={async () => { await deleteItem(deleting!.raw.id); setViewing(null); toast.success('Item dihapus permanen.') }} />
    {managingFolders && <Folders folders={vault.folders} onClose={() => setManagingFolders(false)} />}
  </div>
}

const trashText = (deletedDate: string) => { const days = trashDaysLeft(deletedDate); return days ? `Dihapus permanen dalam ${days} hari` : 'Segera dihapus permanen' }

const edit = (raw: RawCipher, detail: Detail): Editing => ({ raw, form: detail.form, extras: detail.passkeys > 0 || detail.custom.length > 0 })

/** One item. Its secrets are decrypted here, when it opens, and again when a newer version arrives. */
function ItemDrawer({ item, vault, folder, onClose, onEdit, onTrash, onRestore, onDelete }: {
  item: Item; vault: OpenVault; folder: string | null
  onClose: () => void; onEdit: (detail: Detail) => void; onTrash: () => void; onRestore: () => void; onDelete: () => void
}) {
  const { raw, problem } = item
  const [opened, setOpened] = useState<{ raw: RawCipher; detail: Detail } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (problem) return
    let live = true
    openDetail(raw, vault.key).then(detail => { if (live) setOpened({ raw, detail }) }, () => { if (live) setError('Isi item ini tidak bisa dibuka.') })
    return () => { live = false }
  }, [raw, problem, vault.key])
  const detail = opened?.raw === raw ? opened.detail : null
  const trashed = raw.deletedDate !== null

  return <DetailDrawer open onOpenChange={open => { if (!open) onClose() }} title={item.name} subtitle={kindLabel(raw)}
    status={<>{raw.favorite && <Badge variant="secondary">Favorit</Badge>}{trashed && <Badge variant="outline">Di sampah</Badge>}</>}
    loading={!detail && !problem && !error} error={error}
    actions={trashed
      ? <><Button type="button" size="sm" onClick={onRestore}><RotateCcw /> Pulihkan</Button><Button type="button" size="sm" variant="destructive" onClick={onDelete}><Trash2 /> Hapus permanen</Button></>
      : <>{detail && !detail.locked && <Button type="button" size="sm" onClick={() => onEdit(detail)}><Pencil /> Edit</Button>}<Button type="button" size="sm" variant="outline" onClick={onTrash}><Trash2 /> Pindahkan ke sampah</Button></>}>
    {problem ? <div className="space-y-2 text-sm"><p>{problem}</p><p className="text-muted-foreground">Isinya tidak diubah oleh web ini. Coba buka di aplikasi Bitwarden.</p></div>
      : detail && <ItemDetail key={raw.revisionDate} detail={detail} folder={folder} changedAt={raw.revisionDate} />}
  </DetailDrawer>
}

function Autolock() {
  const [minutes, setMinutes] = useState(autolockMinutes)
  return <div className="flex flex-wrap items-center gap-2 pt-2 text-sm text-muted-foreground">
    <Label htmlFor="autolock" className="font-normal">Kunci otomatis jika tidak dipakai selama</Label>
    <Select value={String(minutes)} onValueChange={value => { setAutolockMinutes(Number(value)); setMinutes(Number(value)) }}>
      <SelectTrigger id="autolock" size="sm"><SelectValue /></SelectTrigger>
      <SelectContent>{AUTOLOCK_MINUTES.map(value => <SelectItem key={value} value={String(value)}>{value} menit</SelectItem>)}</SelectContent>
    </Select>
  </div>
}
