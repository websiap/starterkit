import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { AFFILIATE_STATUS_LABELS } from '@/features/shopkit/affiliate-contract'
import { formatNumber, rupiah } from '@/features/shopkit/format'
import { customerHash } from '@/features/shopkit/http'
import { renderPage } from '@/features/shopkit/markdown'
import { Island, storeNotFound, storePage } from '@/features/shopkit/site/Document'
import { database } from '@/server/db'

/** Pendaftaran Afiliasi (`/daftar-afiliasi`). Answers 404 while program is off. */
export const GET: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'private, no-store')
  const db = database(c.env)
  const page = await db.shopkitAffiliateSignupPage(await customerHash(c))
  if (!page) return storeNotFound(c, '/daftar-afiliasi', 'Halaman tidak ditemukan', 'Program afiliasi sedang tidak aktif.')
  const next = encodeURIComponent('/daftar-afiliasi')
  const box = 'rounded-xl border bg-card p-5 text-sm'
  const { program, account, membership, latestTerms } = page
  const canApply = account && !account.isStaffSession && account.type === 'login' && program.signupOpen && (!membership || membership.status === 'rejected')
  return storePage(c, { title: program.name, path: '/daftar-afiliasi', noindex: true, cacheControl: 'private, no-store' }, <div class="mx-auto max-w-xl space-y-5">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold tracking-tight">{program.name}</h1>
      <p class="text-sm text-muted-foreground">Komisi {formatNumber(program.rate)}% · masa aktif {formatNumber(program.days)} hari · minimal pencairan {rupiah(program.minPayout)}.</p>
    </div>
    {!program.signupOpen && <section class={box}><p class="font-medium">Pendaftaran afiliasi sedang ditutup.</p></section>}
    {program.signupOpen && !account && <section class={`${box} space-y-3`}>
      <p>Masuk ke akunmu dulu untuk mendaftar sebagai afiliasi.</p>
      <div class="flex flex-wrap gap-2">
        <a href={`/akun/masuk?next=${next}`} class="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground hover:bg-primary/90">Masuk</a>
        <a href={`/akun/daftar?next=${next}`} class="rounded-md border px-4 py-2 font-medium hover:bg-muted">Daftar akun baru</a>
      </div>
    </section>}
    {account?.isStaffSession && <section class={`${box} border-amber-300 bg-amber-50 text-amber-950`}>
      <p>Kamu sedang masuk sebagai staf (Login Sebagai Pelanggan). Masuk dengan akun pelanggan sendiri untuk mendaftar.</p>
    </section>}
    {account && !account.isStaffSession && account.type !== 'login' && <section class={box}>
      <p class="font-medium">Hanya pelanggan yang bisa login yang dapat bergabung.</p>
    </section>}
    {membership && membership.status !== 'rejected' && <section class={`${box} space-y-2`}>
      <p class="font-medium">Status keanggotaan: {AFFILIATE_STATUS_LABELS[membership.status]}</p>
      <p class="text-muted-foreground">Kode: <span class="font-mono font-semibold text-foreground">{membership.code}</span></p>
      <a href="/akun/afiliasi" class="inline-block rounded-md border px-3 py-1.5 font-medium hover:bg-muted">Buka Halaman Afiliasi</a>
    </section>}
    {membership?.status === 'rejected' && <section class={`${box} border-amber-300 bg-amber-50 text-amber-950`}>
      <p class="font-medium">Pendaftaran sebelumnya ditolak.</p>
      {membership.reason && <p class="mt-1">Alasan: {membership.reason}</p>}
      <p class="mt-1">Kamu bisa mendaftar lagi di bawah ini.</p>
    </section>}
    {canApply && latestTerms && <>
      <section class={`${box} space-y-2`}>
        <h2 class="font-semibold">Syarat Program (versi {latestTerms.version})</h2>
        <div class="prose-store max-h-72 overflow-y-auto text-sm [overflow-wrap:anywhere]" dangerouslySetInnerHTML={{ __html: renderPage(latestTerms.body) }} />
      </section>
      <Island page="affiliate-signup"><p class="py-6 text-center text-muted-foreground">Memuat formulir…</p></Island>
    </>}
  </div>, { data: { affiliateSignup: page } })
}
