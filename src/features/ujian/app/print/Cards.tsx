/** @jsxImportSource react */
// `/app/peserta/kartu`: login cards, eight on a page (SPEC 13). Only admins: the server sends them to nobody else.
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { IdCard } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { renderSVG } from 'uqr'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState } from '@/ui/page'
import { usePublicSettings, useSiteTitle } from '@/ui/site'
import type { Group, LoginCard } from '../../contract'
import { NATIVE_SELECT } from '../bank/Fields'
import { useWords } from '../words'
import { PrintPage } from './Paper'

const EACH = 8
export default function Cards() {
  const [params, setParams] = useSearchParams(), picked = params.get('pilih'), group = params.get('kelas') ?? '', words = useWords(), who = words.participant.toLowerCase(), team = words.group.toLowerCase()
  const { data, error } = useQuery<{ cards: LoginCard[] }>({ queryKey: [`/api/ujian/participants/cards${picked ? `?pilih=${picked}` : group ? `?kelas=${group}` : ''}`] }), groups = useQuery<{ groups: Group[] }>({ queryKey: ['/api/ujian/groups'] }).data?.groups ?? []
  const cards = data?.cards ?? [], sheets = Array.from({ length: Math.ceil(cards.length / EACH) }, (_, i) => cards.slice(i * EACH, (i + 1) * EACH))
  const code = useMemo(() => `data:image/svg+xml,${encodeURIComponent(renderSVG(`${location.origin}/`, { ecc: 'M', border: 0 }))}`, [])
  const sheet = (list: LoginCard[]) => <section key={list[0]!.id} className="grid auto-rows-[66mm] grid-cols-2">{list.map(card => <Card key={card.id} card={card} team={words.group} code={code} />)}</section>
  return <PrintPage back={{ to: '/app/peserta', label: `Semua ${who}` }} title="Kartu peserta" description={`Berisi nomor dan PIN untuk masuk. Gunting di garis putus-putus, lalu bagikan ke ${who} masing-masing.`} ready={cards.length > 0}
    controls={picked === null && !error && <select className={`${NATIVE_SELECT} max-w-60`} aria-label={words.group} value={group} onChange={event => setParams(event.target.value ? { kelas: event.target.value } : {}, { replace: true })}><option value="">Semua {team}</option>{groups.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select>}
    note={cards.length > 0 && `${cards.length} kartu, ${sheets.length} lembar A4.${sheets.length > 1 ? ' Di bawah ini lembar pertama.' : ''} Yang nonaktif tidak ikut dicetak.`}
    preview={sheets[0] && sheet(sheets[0])}>
    {error && !data ? <EmptyState icon={IdCard} title={error.message} description={`Kartu berisi PIN, jadi hanya admin yang bisa mencetaknya.`} /> : !data ? <Skeleton className="h-96" /> : !cards.length ? <EmptyState icon={IdCard} title="Tidak ada kartu untuk dicetak." description={`Belum ada ${who} aktif di sini.`} /> : sheets.map(sheet)}
  </PrintPage>
}

function Card({ card, team, code }: { card: LoginCard; team: string; code: string }) {
  const name = useSiteTitle(), city = usePublicSettings()['ujian.city']
  return <article className="whole flex flex-col overflow-hidden border border-dashed border-[#999] p-[4mm]">
    <div className="border-b border-black pb-[1.5mm]"><b className="line-clamp-1 break-all">{name}</b><p className="line-clamp-1 text-[8pt]">Kartu peserta ujian{city && ` · ${city}`}</p></div>
    <div className="mt-[2.5mm] flex min-h-0 flex-1 gap-[3mm]">
      <div className="min-w-0 flex-1"><p className="line-clamp-2 text-[11pt] leading-tight font-bold break-words">{card.name}</p>{card.group && <p className="line-clamp-1 text-[9pt] break-all">{card.group.toLowerCase().startsWith(team.toLowerCase()) ? card.group : `${team}: ${card.group}`}</p>}
        <p className="mt-[2mm] text-[8pt]">Nomor</p><p className={`leading-tight font-bold break-all ${card.number.length > 14 ? 'text-[10pt]' : 'text-[13pt]'}`}>{card.number}</p>
        <p className="mt-[1.5mm] text-[8pt]">PIN</p><p className="font-mono text-[15pt] leading-tight font-bold tracking-widest">{card.pin}</p></div>
      <img src={code} alt="" className="size-[27mm] shrink-0" />
    </div>
    <p className="text-[8pt] leading-tight">Pindai kode atau buka <b className="break-all">{location.host}</b>, lalu masuk dengan nomor dan PIN.</p>
  </article>
}
