/** @jsxImportSource react */
// "Buat kampanye" (INVENTORY 2.1), as in the prototype: a title, a category, and an optional campaign to copy
// basics from ("Menyalin isi, formulir, dan pengaturan; riwayat donasi tidak ikut."). The prototype's form-type
// select arrives with the form editor (phase 3). A copy never takes a payment or donation history.
import { useQuery } from '@tanstack/react-query'
import type { CampaignRow, Category } from '@/features/donations/contract'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { request } from '@/ui/shared'
import { FormDialog } from '@/features/auth/admin/UserDialogs'

export function CreateCampaignDialog({ categories, onClose }: {
  categories: Category[]
  onClose: () => void
}) {
  // The prototype's "Salin dari kampanye lain (opsional)". The first page of the list is enough to pick from;
  // a long list gets its own picker when a real need appears.
  const { data } = useQuery<{ items: CampaignRow[] }>({ queryKey: ['/api/admin/kampanye'] })
  const sources = data?.items ?? []

  return <FormDialog
    title="Buat kampanye"
    description="Mulai sebagai draf. Anda bisa melengkapi cerita, formulir, dan pembayaran sebelum terbit."
    submit="Buat draf" busyLabel="Membuat…" onClose={onClose}
    onSubmit={async form => {
      const copyFrom = String(form.get('copyFrom') ?? '').trim()
      const { campaign } = await request<{ campaign: CampaignRow }>('/api/admin/kampanye', 'POST', {
        title: String(form.get('title') ?? ''),
        categoryId: Number(form.get('categoryId')),
        currency: String(form.get('currency') ?? 'IDR'),
        copyFrom: copyFrom ? Number(copyFrom) : null,
      })
      window.location.assign(`/admin/kampanye/${campaign.id}`)
    }}>
    <div className="space-y-2">
      <Label htmlFor="campaign-title">Judul</Label>
      <Input id="campaign-title" name="title" required maxLength={160} placeholder="cth: Santunan Yatim Ramadhan" autoFocus />
    </div>
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor="campaign-category">Kategori</Label>
        <CategorySelect categories={categories} name="categoryId" id="campaign-category" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="campaign-currency">Mata uang</Label>
        <Select name="currency" defaultValue="IDR">
          <SelectTrigger id="campaign-currency" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="IDR">Rupiah (Rp)</SelectItem>
            <SelectItem value="MYR">Ringgit (RM)</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
    <div className="space-y-2">
      <Label htmlFor="campaign-copy">Salin dari kampanye lain (opsional)</Label>
      <Select name="copyFrom" defaultValue="">
        <SelectTrigger id="campaign-copy" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value=" ">— Tidak —</SelectItem>
          {sources.map(campaign => <SelectItem key={campaign.id} value={String(campaign.id)}>{campaign.title}</SelectItem>)}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">Menyalin isi, formulir, dan pengaturan; riwayat donasi tidak ikut.</p>
    </div>
  </FormDialog>
}

/** The categories in display order, private ones marked. */
export function CategorySelect({ categories, name, id, defaultValue }: {
  categories: Category[]; name: string; id?: string; defaultValue?: number
}) {
  return <Select name={name} defaultValue={defaultValue !== undefined ? String(defaultValue) : categories[0] ? String(categories[0].id) : undefined}>
    <SelectTrigger id={id} className="w-full"><SelectValue placeholder="Pilih kategori" /></SelectTrigger>
    <SelectContent>
      {categories.map(category => <SelectItem key={category.id} value={String(category.id)}>{category.name}{category.private ? ' (privat)' : ''}</SelectItem>)}
    </SelectContent>
  </Select>
}
