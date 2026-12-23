/** @jsxImportSource react */
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Archive, ArchiveRestore, KeyRound, Pencil, Send, Trash2 } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { codeMessage, longDate, monthName, type HouseDetail, type LinkSettings } from '../contract'
import { Line, Lines, Load, Section, linkUrl, openWa } from './bits'
import { HouseForm } from './HouseForm'
import { HouseMoney } from './HouseMoney'
import { HouseLetters } from './Letters'
import { useMe } from './me'
import { HouseProofs } from './Proofs'
import { HouseRonda } from './Ronda'

export default function HousePage() {
  const { id } = useParams()
  return <Load<HouseDetail> key={id} url={`/api/bukuwarga/houses/${id}`}>{house => <View house={house} />}</Load>
}

type Asking = 'archive' | 'restore' | 'delete' | 'code'

function View({ house }: { house: HouseDetail }) {
  const { can, sees, today, me } = useMe()
  const { data: link } = useQuery<LinkSettings>({ queryKey: ['/api/bukuwarga/link'] })
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState<Asking | null>(null)
  const url = `/api/bukuwarga/houses/${house.id}`, archived = !!house.archivedAt
  const ask: Record<Asking, { title: string; description: string; confirm: string; run: () => Promise<unknown> }> = {
    archive: { title: `Arsipkan rumah ${house.number}?`, description: 'Rumah tidak ditagih lagi setelah bulan ini. Tunggakan yang ada tetap tercatat.', confirm: 'Arsipkan', run: () => request(`${url}/archive`, 'POST', { archived: true }) },
    restore: { title: `Pulihkan rumah ${house.number}?`, description: 'Rumah ditagih lagi, termasuk bulan-bulan selama diarsipkan.', confirm: 'Pulihkan', run: () => request(`${url}/archive`, 'POST', { archived: false }) },
    delete: { title: `Hapus rumah ${house.number}?`, description: 'Hanya untuk rumah yang salah ketik dan belum punya riwayat.', confirm: 'Hapus', run: async () => { await request(url, 'DELETE'); await navigate('/app/rumah') } },
    code: { title: `Ganti kode rumah ${house.number}?`, description: 'Kode lama langsung tidak berlaku. Kirim kode baru kepada penghuni.', confirm: 'Ganti kode', run: async () => { await request(`${url}/code`, 'POST', {}); toast.success('Kode diganti.') } },
  }
  const question = asking && ask[asking]
  return <div className="space-y-6">
    <PageHeader back={{ to: '/app/rumah', label: 'Semua rumah' }} title={<span className="flex flex-wrap items-center gap-2">Rumah {house.number}<Badge variant="secondary">{archived ? 'Diarsipkan' : house.status === 'kosong' ? 'Kosong' : 'Dihuni'}</Badge></span>}
      description={`${house.headName}${house.rt ? `, RT ${house.rt}` : ''}`}
      actions={can('houses') && <>
        {!archived && <Button variant="outline" onClick={() => setEditing(true)}><Pencil />Ubah</Button>}
        <RowActions label={`Aksi untuk rumah ${house.number}`} actions={[{ label: 'Pulihkan', icon: ArchiveRestore, hidden: !archived, onSelect: () => setAsking('restore') }]}
          danger={[{ label: 'Arsipkan', icon: Archive, hidden: archived, onSelect: () => setAsking('archive') }, { label: 'Hapus', icon: Trash2, onSelect: () => setAsking('delete') }]} />
      </>} />
    <div className="grid gap-6 lg:grid-cols-2">
      <Section title="Data rumah">
        <dl className="grid grid-cols-[7rem_minmax(0,1fr)] sm:grid-cols-[9rem_minmax(0,1fr)] gap-y-2 text-sm">
          <dt className="text-muted-foreground">WhatsApp</dt><dd>{house.phone ? `+${house.phone}` : 'Belum diisi'}</dd>
          <dt className="text-muted-foreground">Mulai ditagih</dt><dd>{monthName(house.billedFrom)}</dd>
          {house.archivedAt && <><dt className="text-muted-foreground">Diarsipkan</dt><dd>{longDate(house.archivedAt)}</dd></>}
          {house.code && <><dt className="text-muted-foreground">Kode rumah</dt><dd className="flex flex-wrap items-center gap-2"><code className="rounded bg-muted px-2 py-0.5 text-base tracking-widest">{house.code}</code>
            {!archived && <><Button size="sm" variant="outline" disabled={!house.phone || !link} title={house.phone ? undefined : 'Nomor WA belum diisi'} onClick={() => openWa(house.phone, codeMessage({ ...house, code: house.code! }, linkUrl(link!.token), me!.community.name))}><Send />Kirim kode via WA</Button><Button size="sm" variant="ghost" onClick={() => setAsking('code')}><KeyRound />Ganti</Button></>}</dd></>}
        </dl>
      </Section>
      <Section title="Penghuni">
        <Lines count={house.residents.length} empty="Belum ada penghuni yang dicatat.">{house.residents.map((r, i) => <Line key={i} title={r.name} note={[r.relation, r.phone && `+${r.phone}`].filter(Boolean).join(' · ')} />)}</Lines>
      </Section>
    </div>
    <HouseMoney house={house.id} />
    {sees('proofs') && <HouseProofs house={house.id} />}
    {sees('letters') && <HouseLetters house={house.id} />}
    {sees('ronda') && <HouseRonda house={house.id} />}
    {editing && <HouseForm house={house} today={today} onClose={() => setEditing(false)} />}
    <ConfirmDialog open={question !== null} onOpenChange={open => { if (!open) setAsking(null) }} title={question?.title} description={question?.description} confirmLabel={question?.confirm} destructive={asking === 'delete'} onConfirm={() => question?.run()} />
  </div>
}
