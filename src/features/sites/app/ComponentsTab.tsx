/** @jsxImportSource react */
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { BellOff, Bell, History, Loader, Plus, Power, PowerOff, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  CONNECTOR_FILE, connectorUpdate, manageAction, MANAGE_ACTIVITY, manageRefusal, manageSupported, SITE_MESSAGES,
  type ActivityEntry, type Component, type ComponentItem, type Ignore, type IgnoreItem, type ManageItem, type ManageKind, type Site, type Snapshot,
} from '@/features/sites/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RowActions, type RowAction } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { CONNECTOR_ZIP } from './format'
import { IgnoreDialog, unignore } from './IgnoreDialog'
import { InstallDialog } from './InstallDialog'

// SPEC section 10: the site page's Plugin & tema tab, from the last sync. An action is one job; it is hidden when the
// snapshot says it cannot be done (`manageRefusal`, the same rule the dashboard and the connector enforce). The previous
// version is the one exception: it is shown whenever one is recorded, and says why it cannot be done when it cannot.

/** What the dialog asks before an action that is hard to take back or changes the whole site. */
function confirmation(item: ManageItem, component: Pick<Component, 'name' | 'version'>) {
  const { op, kind } = item
  const name = component.name
  if (op === 'delete') return {
    title: `Hapus ${kind === 'plugin' ? 'plugin' : 'tema'} ${name}?`, confirmLabel: 'Hapus', destructive: true,
    description: kind === 'plugin'
      ? 'Plugin dihapus dari situs beserta filenya. Rutinitas uninstall plugin ikut berjalan dan bisa menghapus data yang disimpannya. Tindakan ini tidak bisa dibatalkan.'
      : 'Tema dihapus dari situs beserta filenya. Tindakan ini tidak bisa dibatalkan.',
  }
  if (op === 'activate' && kind === 'theme') return {
    title: `Aktifkan tema ${name}?`, confirmLabel: 'Aktifkan', destructive: false,
    description: 'Tampilan situs berganti ke tema ini. Pengaturan seperti menu dan widget bisa perlu disesuaikan lagi.',
  }
  if (op === 'rollback') return {
    title: `Kembalikan ${name} ke versi ${item.version}?`, confirmLabel: 'Kembalikan', destructive: false,
    description: `Versi ${component.version} diganti dengan versi ${item.version} dari wordpress.org. Hanya file ${kind === 'plugin' ? 'plugin' : 'tema'} yang dikembalikan; database tidak ikut dikembalikan. Pembaruan terakhir mungkin sudah mengubah data, jadi pastikan ada backup sebelum melanjutkan.`,
  }
  return null
}

const byName = (a: Component, b: Component) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })

export function ComponentsTab({ site, snapshot, ignores }: { site: Site; snapshot: Snapshot | null; ignores: Ignore[] }) {
  const [asking, setAsking] = useState<{ item: ManageItem; component: Component } | null>(null)
  const [installing, setInstalling] = useState<ManageKind | null>(null)
  const [ignoring, setIgnoring] = useState<{ items: IgnoreItem[]; what: string } | null>(null)
  if (!snapshot) return <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">Belum pernah disinkronkan.</p>

  const supported = manageSupported(snapshot)
  const connected = site.status === 'connected'
  // Installing writes files, like deleting does: a site that forbids file changes has neither.
  const canInstall = supported && connected && snapshot.file_mods

  async function run(item: ManageItem, name: string) {
    await request<Site>(`/api/sites/${site.id}/components`, 'POST', item)
    toast.info(`${manageAction(item)}: ${name} sedang dikerjakan.`)
  }
  async function choose(item: ManageItem, component: Component) {
    if (confirmation(item, component)) return setAsking({ item, component })
    try { await run(item, component.name) } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal. Coba lagi.') }
  }
  /** The previous version needs the snapshot to allow it; when it does not, the reason is told (a component outside wordpress.org has none to put back). */
  function chooseRollback(kind: ManageKind, component: Component) {
    const item: ManageItem = { op: 'rollback', kind, file: component.file, version: component.previous! }
    const refusal = manageRefusal(snapshot!, item)
    if (refusal) toast.error(refusal)
    else void choose(item, component)
  }
  /** The ignore that covers this component's update on offer, if any. */
  const ignoreOf = (kind: ManageKind, component: Component) =>
    component.update ? ignores.find(ignore => ignore.kind === kind && ignore.file === component.file && ignore.version === component.update) : undefined

  function actions(kind: ManageKind, component: Component): { actions: RowAction[]; danger: RowAction[] } {
    const available = (op: ComponentItem['op']) => supported && connected && !manageRefusal(snapshot!, { op, kind, file: component.file })
    const pick = (op: ComponentItem['op']) => () => void choose({ op, kind, file: component.file }, component)
    const disabled = site.busy
    const ignored = ignoreOf(kind, component)
    const update: IgnoreItem = { site: site.id, kind, file: component.file, version: component.update ?? '' }
    return {
      actions: [
        { label: 'Aktifkan', icon: Power, onSelect: pick('activate'), hidden: !available('activate'), disabled },
        { label: 'Nonaktifkan', icon: PowerOff, onSelect: pick('deactivate'), hidden: kind === 'theme' || !available('deactivate'), disabled },
        { label: `Versi sebelumnya (${component.previous})`, icon: History, onSelect: () => chooseRollback(kind, component), disabled,
          hidden: !supported || !connected || !component.previous || component.file === CONNECTOR_FILE },
        { label: ignored ? 'Batal abaikan pembaruan' : 'Abaikan pembaruan', icon: ignored ? Bell : BellOff, hidden: !component.update,
          onSelect: () => ignored ? void unignore([update]) : setIgnoring({ items: [update], what: `pembaruan ${component.name}` }) },
      ],
      danger: [{ label: 'Hapus', icon: Trash2, onSelect: pick('delete'), hidden: !available('delete'), disabled }],
    }
  }

  const sections: { kind: ManageKind; title: string; list: Component[] }[] = [
    { kind: 'plugin', title: 'Plugin', list: [...snapshot.plugins].sort(byName) },
    { kind: 'theme', title: 'Tema', list: [...snapshot.themes].sort(byName) },
  ]
  const dialog = asking && confirmation(asking.item, asking.component)

  return <div className="space-y-4">
    {!supported && <p className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
      Connector Jagawp di situs ini ({snapshot.connector}) belum bisa mengelola plugin dan tema. {connectorUpdate(snapshot) === 'self'
        ? <>Perbarui connector dulu lewat <Link className="font-medium text-primary underline underline-offset-4" to={`/app/pembaruan?sites=${site.id}`}>Pembaruan</Link>.</>
        : <>Perbarui sekali secara manual: <a className="font-medium text-primary underline underline-offset-4" href={CONNECTOR_ZIP} download>unduh connector</a>, lalu pasang lewat Plugin › Tambah Baru › Unggah Plugin (langkahnya ada di tab Pembaruan).</>}
    </p>}
    {supported && site.busy && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader className="size-4 animate-spin" />Situs sedang mengerjakan tugas. Tindakan bisa dipilih lagi setelah selesai.</p>}
    {supported && !connected && <p className="text-sm text-muted-foreground">Tindakan tersedia setelah situs terhubung dan tidak dijeda.</p>}
    {supported && connected && !snapshot.file_mods && <p className="text-sm text-muted-foreground">{SITE_MESSAGES.fileMods} Plugin dan tema tidak bisa dipasang, dihapus, atau dikembalikan ke versi lama dari dashboard.</p>}

    {sections.map(({ kind, title, list }) => <section key={kind} className="space-y-2" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{title} <span className="text-muted-foreground">({list.length})</span></h2>
        {canInstall && <Button size="sm" variant="outline" onClick={() => setInstalling(kind)}><Plus />Pasang {kind === 'plugin' ? 'plugin' : 'tema'}</Button>}
      </div>
      <div className="divide-y rounded-xl border bg-card">
        {list.map(component => {
          const menu = actions(kind, component)
          const ignored = ignoreOf(kind, component)
          return <div key={component.file} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 text-sm">
            <div className="min-w-0 flex-1 basis-48">
              <div className="break-words font-medium">{component.name}</div>
              <div className="text-xs text-muted-foreground">
                {component.version}{component.update && <> → <b>{component.update}</b></>}
                {ignored && ` · diabaikan${ignored.scope === 'all' ? ' di semua situs' : ''}`}
                {component.parent && ` · tema anak dari ${component.parent}`}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={component.active ? 'success' : 'secondary'}>{component.active ? 'Aktif' : 'Nonaktif'}</Badge>
              {supported && <Badge variant="outline">{component.origin === 'wporg' ? 'wordpress.org' : 'Lainnya'}</Badge>}
            </div>
            <RowActions label={`Aksi untuk ${component.name}`} {...menu} />
          </div>
        })}
        {!list.length && <p className="p-4 text-center text-sm text-muted-foreground">Tidak ada.</p>}
      </div>
    </section>)}

    <ConfirmDialog open={!!asking} onOpenChange={(value) => { if (!value) setAsking(null) }}
      title={dialog?.title} description={dialog?.description} confirmLabel={dialog?.confirmLabel} destructive={dialog?.destructive}
      onConfirm={() => run(asking!.item, asking!.component.name)} />
    {installing && <InstallDialog site={site} kind={installing} installed={installing === 'plugin' ? snapshot.plugins : snapshot.themes}
      onInstall={(item) => run(item, item.name)} onClose={() => setInstalling(null)} />}
    {ignoring && <IgnoreDialog items={ignoring.items} what={ignoring.what} onClose={() => setIgnoring(null)} />}
  </div>
}

/**
 * Tells how a plugin or theme action ended, when its entry reaches the site's activity: the action may end a while after
 * the click, and the person may be on another tab. What is there when the page opens is not told again.
 */
export function useManageResults(activity: ActivityEntry[] | undefined) {
  const seen = useRef<number | null>(null)
  useEffect(() => {
    if (!activity) return
    if (seen.current !== null) {
      const fresh = activity.filter(entry => entry.id > seen.current! && MANAGE_ACTIVITY.includes(entry.action)).reverse()
      for (const entry of fresh) {
        const what = `${entry.action}: ${entry.target}`
        // A success with something to say is a warning: the home page broke after it, or it was only confirmed by a sync.
        if (entry.result === 'berhasil') (entry.detail ? toast.warning(`${what}. ${entry.detail}`) : toast.success(`${what} selesai.`))
        else if (entry.result === 'gagal') toast.error(`${what} gagal. ${entry.detail}`)
        else toast.warning(`${what}: hasilnya belum pasti. ${entry.detail}`)
      }
    }
    seen.current = Math.max(seen.current ?? 0, ...activity.map(entry => entry.id))
  }, [activity])
}
