import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { customerHash } from '@/features/shopkit/http'
import type { ResellerIsland } from '@/features/shopkit/site/ResellerSignup'
import { Island, storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { database } from '@/server/db'

/**
 * Pendaftaran Reseller. Visitors are asked to sign in first; a signed-in customer sees the form, or where their
 * application stands. Answers 404 while staff keep the page off.
 */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const page = await db.shopkitResellerSignupPage(await customerHash(c))
  if (!page) return storeNotFound(c, '/daftar-reseller', 'Halaman tidak ditemukan', 'Pendaftaran reseller sedang ditutup.')
  const { form, account, group, application } = page
  const next = encodeURIComponent('/daftar-reseller')
  const box = 'rounded-xl border bg-card p-5 text-sm'
  const canApply = account && !group && application?.status !== 'pending'
  const emailed = application?.status === 'pending' && await db.shopkitSendsEmail('customer_reseller_approved', 'customer_reseller_rejected')
  const island: ResellerIsland = { questions: form.questions, phone: account?.phone ?? '' }
  return storePage(c, { title: form.title, path: '/daftar-reseller' }, <div class="mx-auto max-w-xl space-y-5">
    <div class="space-y-2">
      <h1 class="text-2xl font-semibold tracking-tight">{form.title}</h1>
      {form.intro && <p class="whitespace-pre-line text-muted-foreground">{form.intro}</p>}
    </div>
    {!account && <section class={`${box} space-y-3`}>
      <p>Masuk ke akunmu dulu untuk mendaftar. Setelah disetujui, harga reseller langsung tampil saat kamu masuk.</p>
      <div class="flex flex-wrap gap-2">
        <a href={`/akun/masuk?next=${next}`} class="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground hover:bg-primary/90">Masuk</a>
        <a href={`/akun/daftar?next=${next}`} class="rounded-md border px-4 py-2 font-medium hover:bg-muted">Daftar akun baru</a>
      </div>
    </section>}
    {group && <section class={box}><p class="font-medium">Kamu sudah terdaftar sebagai reseller ({group}).</p>
      <p class="mt-1 text-muted-foreground">Harga reseller tampil di setiap produk selama kamu masuk ke akun.</p></section>}
    {!group && application?.status === 'pending' && <section class={box}><p class="font-medium">Pendaftaranmu sedang diperiksa.</p>
      <p class="mt-1 text-muted-foreground">{emailed ? `Kami kabari lewat email ke ${account?.email} setelah diputuskan.` : 'Buka lagi halaman ini nanti untuk melihat hasilnya.'}</p></section>}
    {!group && application?.status === 'rejected' && <section class={`${box} border-amber-300 bg-amber-50`}>
      <p class="font-medium">Pendaftaran sebelumnya belum bisa kami terima.</p>
      {application.reason && <p class="mt-1">Alasan: {application.reason}</p>}
      <p class="mt-1 text-muted-foreground">Kamu bisa mendaftar lagi di bawah ini.</p></section>}
    {canApply && <>
      <p class="text-sm text-muted-foreground">Mendaftar sebagai <span class="font-medium text-foreground">{account.name}</span> ({account.email}).</p>
      <Island page="reseller"><p class="py-10 text-center text-muted-foreground">Memuat…</p></Island>
    </>}
  </div>, { data: { reseller: island } })
}
