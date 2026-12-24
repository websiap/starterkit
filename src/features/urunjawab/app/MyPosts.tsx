/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { PenLine } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { EmptyState, PageHeader } from '@/ui/page'
import { postPath, type PostListItem, type PostStatus } from '../contract'
import { nf } from '../format'
import { takeFlash } from './flash'
import { Ago } from './parts'
import { CARD_LIST } from './styles'

const TABS = { semua: 'Semua', published: 'Tayang', pending: 'Menunggu', rejected: 'Ditolak' } as const
const BADGES: Partial<Record<PostStatus, { variant: 'warning' | 'destructive'; label: string }>> = { pending: { variant: 'warning', label: 'Menunggu ditinjau' }, rejected: { variant: 'destructive', label: 'Ditolak' } }

export default function MyPosts() {
  const { data, error } = useQuery<{ items: PostListItem[] }>({ queryKey: ['/api/urunjawab/mine'] })
  const [tab, setTab] = useState<keyof typeof TABS>('semua')
  // Sending a post from the public site ends here.
  useEffect(() => { const message = takeFlash(); if (message) toast.success(message) }, [])
  const items = data?.items ?? []
  const of = (status: string) => status === 'semua' ? items : items.filter(item => item.status === status)
  const list = of(tab)
  return <div className="space-y-6">
    <PageHeader title="Tulisan saya" description="Pertanyaan dan jawaban yang kamu kirim." actions={<Button asChild><a href="/tanya">Bertanya</a></Button>} />
    {items.some(item => item.status === 'pending') && <p className="max-w-3xl rounded-lg bg-warning/10 px-3 py-2 text-sm">Tulisanmu ditinjau moderator sampai satu disetujui. Setelah itu tulisan berikutnya langsung tayang, dan kamu bisa berkomentar serta memberi suara.</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    {data && <>
      <div className="max-w-full overflow-x-auto"><Tabs value={tab} onValueChange={value => setTab(value as typeof tab)}><TabsList>{Object.entries(TABS).map(([id, label]) =>
        <TabsTrigger key={id} value={id}>{label} <span className="text-muted-foreground tabular-nums">{of(id).length}</span></TabsTrigger>)}</TabsList></Tabs></div>
      {list.length ? <ul className={CARD_LIST}>{list.map(item => { const badge = BADGES[item.status]; return <li key={item.id} className="space-y-1.5 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span>{item.kind === 'question' ? 'Pertanyaan' : 'Jawaban'}</span>
          {badge ? <Badge variant={badge.variant}>{badge.label}</Badge> : <span className="tabular-nums">{nf(item.vote_count)} suara</span>}{item.accepted && <Badge variant="success">{item.kind === 'question' ? 'Terjawab' : 'Diterima'}</Badge>}
          <span className="ml-auto"><Ago at={item.created_at} /></span></div>
        <a className="block font-medium break-words hover:text-primary hover:underline" href={postPath(item)}>{item.question.title}</a>
        <p className="line-clamp-2 text-sm break-words text-muted-foreground">{item.excerpt}</p>
        {item.status === 'rejected' && <><p className="text-sm break-words"><b className="font-medium">Alasan:</b> {item.reject_reason}</p><Button size="sm" variant="outline" asChild><a href={`/tanya?sunting=${item.id}`}>Sunting dan kirim lagi</a></Button></>}
      </li> })}</ul> : <EmptyState className="max-w-3xl" icon={PenLine} title="Belum ada tulisan di sini" />}
    </>}
  </div>
}
