/** @jsxImportSource react */
import type { ComponentType } from 'react'
import { BookOpen, Bot, ChevronLeft, ChevronsUpDown, Copy, ExternalLink, Globe, Inbox, KeyRound, ListChecks, MessageCircle, MessagesSquare, Rocket, Settings2 } from 'lucide-react'
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { Product, ProductSummary } from '@/features/feedback/contract'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/ui/components/dropdown-menu'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/ui/components/select'
import Missing from '@/ui/Missing'
import type { Workspace } from '@/ui/shared'
import { AiSettings, RulesSettings } from '../admin/AiSettings'
import { GeneralSettings } from '../admin/ProductGeneral'
import { WebSettings } from '../admin/WebSettings'
import { SsoSettings, WidgetSettings } from '../admin/WidgetSettings'
import { Changelog } from './Changelog'
import { summaryOf, useProducts, workspacePath } from './current-product'
import { Help } from './Help'
import { useInboxCounts } from './live'
import { Posts } from './Posts'
import { ProductMark } from './ProductMark'

type Section = { id: string; label: string; icon: ComponentType<{ className?: string }> }
/** The workspace's sections, grouped as its navigation shows them (the first group unlabelled, under the Inbox link);
 *  "Pengaturan" is for admins only. */
const GROUPS: { label: string; hidden?: true; admin?: true; items: Section[] }[] = [
  { label: 'Masukan', hidden: true, items: [{ id: 'masukan', label: 'Masukan', icon: MessagesSquare }] },
  { label: 'Konten', items: [{ id: 'bantuan', label: 'Pusat bantuan', icon: BookOpen }, { id: 'rilis', label: 'Catatan rilis', icon: Rocket }] },
  { label: 'Pengaturan', admin: true, items: [
    { id: 'umum', label: 'Umum', icon: Settings2 },
    { id: 'widget', label: 'Widget', icon: MessageCircle },
    { id: 'ai', label: 'Asisten AI', icon: Bot },
    { id: 'aturan', label: 'Aturan', icon: ListChecks },
    { id: 'website', label: 'Sumber website', icon: Globe },
    { id: 'sso', label: 'SSO', icon: KeyRound },
  ] },
]
/** Not a section: the mobile select's entry for the Inbox filtered to this product. */
const INBOX = 'inbox'

/**
 * `/app/produk/:slug/:bagian`: one product's workspace. The header holds the product (switching keeps the section) and
 * its portal; the left column is the grouped section navigation (a select on mobile); the right column is the section.
 * Admins also reach archived products here, to restore them.
 */
export default function ProductWorkspace() {
  const { user } = useOutletContext<Workspace>()
  const admin = user.role === 'admin'
  const { slug, bagian } = useParams()
  const navigate = useNavigate()
  const staff = useProducts()
  const full = useQuery<Product[]>({ queryKey: ['/api/admin/feedback/products'], enabled: admin })
  const { data: counts } = useInboxCounts()
  const loading = admin ? full : staff
  if (loading.error) return <p role="alert" className="text-destructive">{loading.error.message}</p>
  if (!loading.data) return <p role="status">Memuat produk…</p>

  const row = admin ? full.data!.find(item => item.slug === slug) : undefined
  const product: ProductSummary | undefined = row ? summaryOf(row) : staff.data?.find(item => item.slug === slug)
  const groups = GROUPS.filter(group => admin || !group.admin)
  const section = bagian ?? 'masukan'
  if (!product || !groups.some(group => group.items.some(item => item.id === section))) return <Missing />
  const others = admin ? full.data!.filter(item => item.archived_at === null).map(summaryOf) : staff.data ?? []
  const archived = row?.archived_at != null
  const portal = `/p/${product.slug}`
  const unread = counts?.products[product.id] ?? 0

  const open = (next: string) => navigate(next === INBOX ? `/app?produk=${product.slug}` : workspacePath(product.slug, next))

  return <div className="space-y-6">
    <div className="space-y-3">
      <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground"><Link to="/app/produk"><ChevronLeft />Semua produk</Link></Button>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <ProductMark product={product} className="size-9 text-base" />
          <h1 className="truncate text-2xl font-semibold tracking-tight">{product.name}</h1>
          {others.length > 1 && <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8 shrink-0" aria-label="Ganti produk"><ChevronsUpDown /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              <DropdownMenuLabel>Ganti produk</DropdownMenuLabel>
              {others.map(item => <DropdownMenuItem key={item.id} onSelect={() => navigate(workspacePath(item.slug, section))}>
                <ProductMark product={item} className="size-5" /><span className="flex-1 truncate">{item.name}</span>
                {counts?.products[item.id] ? <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground" aria-label={`${counts.products[item.id]} perlu dibalas`}>{counts.products[item.id]}</span> : null}
              </DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>}
          {archived && <Badge variant="secondary">Diarsipkan</Badge>}
        </div>
        {!archived && <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" asChild><a href={portal} target="_blank" rel="noreferrer"><ExternalLink />Buka portal</a></Button>
          <Button variant="outline" onClick={() => {
            void navigator.clipboard.writeText(`${location.origin}${portal}`).then(() => toast.success('Alamat portal disalin.'), () => toast.error('Gagal menyalin.'))
          }}><Copy />Salin alamat portal</Button>
        </div>}
      </div>
    </div>

    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[12rem_minmax(0,1fr)]">
      <div className="lg:hidden">
        <Select value={section} onValueChange={open}>
          <SelectTrigger className="w-full" aria-label="Bagian produk"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={INBOX}>Inbox{unread ? ` (${unread})` : ''}</SelectItem>
            {groups.map(group => <SelectGroup key={group.label}>
              {!group.hidden && <SelectLabel>{group.label}</SelectLabel>}
              {group.items.map(item => <SelectItem key={item.id} value={item.id}>{item.label}</SelectItem>)}
            </SelectGroup>)}
          </SelectContent>
        </Select>
      </div>
      <nav aria-label="Bagian produk" className="hidden space-y-5 lg:block">
        {groups.map((group, index) => <div key={group.label} className="space-y-1">
          {index === 0 && <Link to={`/app?produk=${product.slug}`} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent">
            <Inbox className="size-4" />Inbox
            {unread > 0 && <span className="ml-auto rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground" aria-label={`${unread} perlu dibalas`}>{unread}</span>}
          </Link>}
          {!group.hidden && <p className="px-2 text-xs font-medium text-muted-foreground">{group.label}</p>}
          {group.items.map(item => <Link key={item.id} to={workspacePath(product.slug, item.id)} aria-current={section === item.id ? 'page' : undefined}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-accent-foreground">
            <item.icon className="size-4" />{item.label}
          </Link>)}
        </div>)}
      </nav>

      <div className="min-w-0">
        {section === 'masukan' && <Posts key={product.id} product={product} />}
        {section === 'bantuan' && <Help key={product.id} product={product} />}
        {section === 'rilis' && <Changelog key={product.id} product={product} />}
        {row && section === 'umum' && <GeneralSettings key={row.id} product={row} />}
        {row && section === 'widget' && <WidgetSettings key={row.updated_at} product={row} />}
        {row && section === 'ai' && <AiSettings key={row.updated_at} product={row} />}
        {row && section === 'aturan' && <RulesSettings key={row.id} product={row} />}
        {row && section === 'website' && <WebSettings key={row.id} product={row} />}
        {row && section === 'sso' && <SsoSettings key={row.updated_at} product={row} />}
      </div>
    </div>
  </div>
}
