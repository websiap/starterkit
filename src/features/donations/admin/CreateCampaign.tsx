/** @jsxImportSource react */
// "Buat kampanye" (INVENTORY 2.1): a title, a category, and a currency. Copying another campaign is the list's
// "Duplikat" action (INVENTORY 2.3); a copy never takes a payment or donation history.
import type { CampaignRow, Category } from '@/features/donations/contract'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { request } from '@/ui/shared'
import { FormDialog } from '@/features/auth/admin/UserDialogs'

export function CreateCampaignDialog({ categories, copyFrom, onClose }: {
  categories: Category[]
  copyFrom?: CampaignRow
  onClose: () => void
}) {
  return <FormDialog
    title={copyFrom ? `Duplikat ${copyFrom.title}` : 'Buat kampanye'}
    description="Mulai sebagai draf. Lengkapi cerita, formulir, dan pembayaran sebelum terbit."
    submit={copyFrom ? 'Duplikat' : 'Buat draf'} busyLabel="Membuat…" onClose={onClose}
    onSubmit={async data => {
      const { campaign } = await request<{ campaign: CampaignRow }>('/api/admin/kampanye', 'POST', {
        title: String(data.get('title') ?? ''),
        categoryId: Number(data.get('categoryId')),
        currency: String(data.get('currency') ?? 'IDR'),
        copyFrom: copyFrom?.id ?? null,
      })
      window.location.assign(`/admin/kampanye/${campaign.id}`)
    }}>
    <div className="space-y-2">
      <Label htmlFor="campaign-title">Judul</Label>
      <Input id="campaign-title" name="title" required maxLength={160} placeholder="cth: Santunan Yatim Ramadhan" autoFocus defaultValue={copyFrom ? `${copyFrom.title} (salinan)` : ''} />
    </div>
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor="campaign-category">Kategori</Label>
        <CategorySelect categories={categories} name="categoryId" id="campaign-category" defaultValue={copyFrom?.categoryId} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="campaign-currency">Mata uang</Label>
        <Select name="currency" defaultValue={copyFrom?.currency ?? 'IDR'}>
          <SelectTrigger id="campaign-currency" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="IDR">Rupiah (Rp)</SelectItem>
            <SelectItem value="MYR">Ringgit (RM)</SelectItem>
          </SelectContent>
        </Select>
      </div>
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
