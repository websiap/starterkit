/** @jsxImportSource react */
// What the home page shows (SPEC §7.3): a list, or one published page. Nothing changes until "Simpan beranda".
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { HomeChoice, SiteSettings } from '@/features/cms/site/contract'
import { EntryPicker } from '@/features/cms/admin/entries/pickers'
import { RequestError, request, useUnsaved } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { SitePreview } from './SitePreview'

export default function HomeEditor() {
  const { data, error } = useQuery<SiteSettings>({ queryKey: ['/api/admin/site'] })
  if (error) return <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!data) return <p className="text-sm text-muted-foreground">Memuat…</p>
  return <HomeForm settings={data} />
}

/** The choice on screen: a page choice may not have its page yet. */
type Choice = { kind: 'list'; type: string } | { kind: 'page'; type: string; id: number | null }

function HomeForm({ settings }: { settings: SiteSettings }) {
  const toChoice = (home: HomeChoice | null): Choice | null => !home ? null : home.kind === 'list' ? home
    : { ...home, type: settings.entries[home.id]?.type ?? settings.pageTypes[0]?.type ?? '' }
  const [saved, setSaved] = useState(() => toChoice(settings.home))
  const [edited, setEdited] = useState<Choice | null>(null)
  const [busy, setBusy] = useState(false)
  const choice = edited ?? saved
  const dirty = edited !== null && JSON.stringify(edited) !== JSON.stringify(saved)
  useUnsaved(dirty, busy)
  const home: HomeChoice | null = choice?.kind === 'list' ? choice : choice?.id ? { kind: 'page', id: choice.id } : null

  async function save() {
    if (!home) return
    setBusy(true)
    try {
      await request('/api/admin/site/home', 'PUT', { home })
      setSaved(choice)
      setEdited(null)
      toast.success('Beranda disimpan.')
    } catch (error) {
      toast.error(error instanceof RequestError ? error.message : 'Gagal menyimpan.')
    } finally { setBusy(false) }
  }

  const option = (checked: boolean, pick: () => void, title: string, about: string, extra?: ReactNode) => <div className="rounded-lg border p-3 has-checked:border-primary">
    <label className="flex cursor-pointer items-start gap-3">
      <input type="radio" name="home" className="mt-1 accent-primary" checked={checked} onChange={pick} />
      <span><span className="block font-medium">{title}</span><span className="block text-sm text-muted-foreground">{about}</span></span>
    </label>
    {extra && <div className="mt-3 pl-7">{extra}</div>}
  </div>

  return <div className="space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Beranda</h1>
      <p className="text-sm text-muted-foreground">Halaman pertama yang dilihat pengunjung.</p>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <Button disabled={!dirty || !home || busy} onClick={() => void save()}>Simpan beranda</Button>
      <p className="text-sm text-muted-foreground" role="status">{dirty ? home ? 'Belum disimpan. Situs belum berubah.' : 'Pilih halamannya dulu.' : ''}</p>
    </div>
    <div className="grid gap-6 xl:grid-cols-2">
      <fieldset className="min-w-0 space-y-3">
        <legend className="sr-only">Isi beranda</legend>
        {settings.lists.map(list => <div key={list.type}>
          {option(choice?.kind === 'list' && choice.type === list.type, () => setEdited({ kind: 'list', type: list.type }),
            `Daftar ${list.label.toLowerCase()}`, `${list.label} terbaru di atas.`)}
        </div>)}
        {settings.pageTypes.map(page => {
          const checked = choice?.kind === 'page' && choice.type === page.type
          return <div key={page.type}>
            {option(checked, () => setEdited(saved?.kind === 'page' && saved.type === page.type ? saved : { kind: 'page', type: page.type, id: null }),
              `Satu ${page.label.toLowerCase()} pilihan`, 'Misalnya halaman profil. Hanya yang sudah terbit.',
              checked && <div className="space-y-2">
                <EntryPicker id={`home-${page.type}`} typeId={page.type} value={choice.id} liveOnly onChange={id => setEdited({ kind: 'page', type: page.type, id })} />
                <Link className="text-sm text-primary underline" to={`/admin/types/${page.type}/new`}>Buat {page.label.toLowerCase()} baru</Link>
              </div>)}
          </div>
        })}
      </fieldset>
      {home && <SitePreview value={{ home }} />}
    </div>
  </div>
}
