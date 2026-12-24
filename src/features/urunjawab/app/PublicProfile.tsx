/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Check, Lock } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { PageHeader } from '@/ui/page'
import { cn } from '@/ui/utils'
import { LEVELS, LEVEL_RIGHTS, type MyProfile } from '../contract'
import { nf } from '../format'
import { run } from './parts'

const URL = '/api/urunjawab/profile'
export default function PublicProfile() {
  const { data, error } = useQuery<MyProfile>({ queryKey: [URL] })
  return <div className="space-y-6">
    <PageHeader title="Profil publik" description="Yang dilihat orang lain di halaman profilmu." actions={data?.handle && <Button variant="outline" asChild><a href={`/u/${data.handle}`}>Lihat profil</a></Button>} />
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    {data && <><BioForm key={data.bio} profile={data} />{data.reputation && <Levels profile={data} />}</>}
  </div>
}
function BioForm({ profile }: { profile: MyProfile }) {
  const [bio, setBio] = useState(profile.bio)
  const [busy, setBusy] = useState(false)
  async function save(event: FormEvent) { event.preventDefault(); setBusy(true); await run(URL, 'PUT', 'Profil disimpan.', { bio }); setBusy(false) }
  return <form className="max-w-xl space-y-4" onSubmit={save}>
    <div className="space-y-2"><Label htmlFor="handle">Nama tautan</Label><Input id="handle" readOnly value={profile.handle ? `@${profile.handle}` : 'Dibuat saat kamu menulis pertama kali'} aria-describedby="handle-petunjuk" />
      <p id="handle-petunjuk" className="text-xs text-muted-foreground">Dibuat dari namamu saat menulis pertama kali dan tidak berubah. Email dan username tidak pernah tampil.</p></div>
    <div className="space-y-2"><Label htmlFor="bio">Bio</Label><Textarea id="bio" rows={3} value={bio} onChange={event => setBio(event.target.value)} aria-describedby="bio-petunjuk" /><p id="bio-petunjuk" className="text-xs text-muted-foreground">Paling banyak 300 karakter ({nf(bio.length)}).</p></div>
    <Button disabled={busy || bio === profile.bio}>Simpan</Button>
  </form>
}
function Levels({ profile: { points, level, thresholds } }: { profile: MyProfile }) {
  const next = thresholds[level - 1]
  return <section className="max-w-xl space-y-3 border-t pt-6">
    <h2 className="font-semibold">{nf(points)} poin, tingkat {level} ({LEVELS[level - 1]})</h2>
    <p className="text-sm text-muted-foreground">{next === undefined ? 'Ini tingkat tertinggi.' : `${nf(next - points)} poin lagi untuk naik tingkat.`} Poin didapat saat orang lain memberi suara naik atau menerima jawabanmu.</p>
    <ol className="divide-y rounded-xl border bg-card">{LEVELS.map((name, n) => { const open = n < level, Icon = open ? Check : Lock; return <li key={name} className={cn('flex gap-3 px-4 py-3 text-sm', !open && 'text-muted-foreground')}>
      <Icon className={cn('mt-0.5 size-4 shrink-0', open && 'text-success')} aria-label={open ? 'Terbuka' : 'Terkunci'} /><span className="flex-1"><b className="font-medium">{name}</b><br />{LEVEL_RIGHTS[n]}</span><span className="tabular-nums">{nf(n ? thresholds[n - 1]! : 0)}</span></li> })}</ol>
  </section>
}
