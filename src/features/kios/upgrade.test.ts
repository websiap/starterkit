import { env, runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { applyMigrations, migrations } from '@/server/migrations'
import { putSetting } from '@/features/settings/server'
import { invalidateStorefront } from './cache'
import type { OrderDetail, OrderList } from './order'
import type { Product } from './product'
import { forgetStorefront } from './public-cache'
import type { VoucherList } from './voucher'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// TC-55: a database made by v0.1.0 (its last migration is `kios_0007_stats`) upgrades and keeps what it holds. The rows
// are those of a store made with v0.1.0 itself; the same store was also opened with version 2 by hand (PLAN 17).
const V1 = migrations.filter((m) => !/^kios_00(0[89]|[1-9]\d)_/.test(m.name))
const inDb = <T>(fn: (storage: DurableObjectStorage) => T | Promise<T>) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage))
const FILE = 'd-2d1ac6d42d011ae54312b2a7f7452ffc', BANK = '{"bank":"BCA","name":"Dina","number":"1234567890"}'
const [PAID, PENDING, FREE] = [['KL-261226-0001', '0b0b61f886ec8868f6007693'], ['KL-261226-0002', '173da399d09a97b3540d61c5'], ['KL-261226-0003', '775f91cb5676b3f49256d371']]
let admin = ''

beforeEach(async () => {
  forgetStorefront()
  await env.FILES.put(FILE, 'isi berkas lama')
  await inDb(async (storage) => {
    await storage.deleteAll()
    applyMigrations(storage, V1)
    const { sql } = storage, at = 1798269900154, until = Date.now() + 86_400_000
    expect(sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'kios_flash_sales'").toArray()).toEqual([])
    const product = (...values: SqlStorageValue[]) => sql.exec(`INSERT INTO kios_products(id,code,title,description,image_key,price_type,price,compare_price,min_price,suggested_price,stock,max_per_order,button_label,layout,ask_name,ask_phone,questions,success_message,deleted_at,created_at,updated_at)
      VALUES(?,?,?,?,NULL,?,?,?,?,?,?,NULL,'Beli Sekarang','default','off','off','[]',?,NULL,${at},${at})`, ...values)
    product(1, 'zshilbxdat31', 'E-Book Lama', 'Baris satu\nBaris <dua> & tiga\n\nParagraf baru', 'fixed', 49000, 80000, 0, 0, 7, 'Selamat belajar')
    product(2, 'p6g4v4crfqox', 'Gratisan', '', 'fixed', 0, null, 0, 0, null, '')
    product(3, '66tqo9vcoac8', 'Seikhlasnya', '', 'pwyw', 0, null, 5000, 20000, null, '')
    for (const id of [1, 2, 3]) {
      sql.exec("INSERT INTO kios_product_files(product_id,position,kind,name,file_key,url,size) VALUES(?,0,'upload','ebook.pdf',?,NULL,24),(?,1,'link','Unduh',NULL,'https://drive.example.com/file',NULL)", id, FILE, id)
      sql.exec("INSERT INTO kios_blocks(page_id,type,position,visible,highlight,wiggle,show_from,show_until,data,product_id,created_at,updated_at) VALUES((SELECT id FROM kios_pages ORDER BY id LIMIT 1),'product',?,1,0,0,NULL,NULL,'{}',?,1,1)", id, id)
    }
    sql.exec(`INSERT INTO kios_vouchers(id,name,code,kind,value,max_amount,min_total,quota,start_day,end_day,shown,created_at,updated_at) VALUES(1,'Diskon lama','LAMA10','percent',10,NULL,0,NULL,NULL,NULL,1,${at},${at})`)
    const order = (...values: SqlStorageValue[]) => sql.exec(`INSERT INTO kios_orders(id,number,secret,subtotal,discount,voucher_code,unique_code,total,method,bank,status,expires_at,paid_at,voucher_id,email,name,phone,answers,report,note,stock_held,stock_short,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'budi@example.com','','','[]',NULL,'',1,0,${at},${at})`, ...values)
    order(1, ...PAID, 98000, 9800, 'LAMA10', 370, 88570, 'transfer', BANK, 'paid', until, at, 1)
    order(2, ...PENDING, 49000, 0, '', 282, 49282, 'transfer', BANK, 'pending', until, null, null)
    order(3, ...FREE, 0, 0, '', 0, 0, 'free', null, 'paid', null, at, null)
    sql.exec("INSERT INTO kios_order_items(order_id,product_id,title,price,quantity) VALUES(1,1,'E-Book Lama',49000,2),(2,1,'E-Book Lama',49000,1),(3,2,'Gratisan',0,1)")
    sql.exec("INSERT INTO kios_bank_accounts(position,bank,name,number) VALUES(0,'BCA','Dina','1234567890')")
    // The Worker of version 2 starts.
    applyMigrations(storage)
    for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.kios.test', 'mail.fromAddress': 'toko@kios.test', 'mail.password': 'x' })) putSetting(sql, key, value, null)
    expect(sql.exec('PRAGMA foreign_key_check').toArray()).toEqual([])
    invalidateStorefront(sql)
  })
  admin = (await bootstrapAdmin()).cookie
})
const read = async <T>(path: string) => (await call(path, { cookie: admin })).json<T>()

describe('a store of v0.1.0', () => {
  it('keeps its products, prices, orders, and vouchers (TC-55)', async () => {
    const product = await read<Product>('/api/admin/kios/produk/1')
    expect(product).toMatchObject({ title: 'E-Book Lama', price: 49000, comparePrice: 80000, stock: 7, successMessage: 'Selamat belajar', flash: null, addons: [], addonRequired: false, showReviews: true, showSold: false, sold: null, videoUrl: '' })
    expect(product.files).toHaveLength(2)
    const page = await (await call('/p/zshilbxdat31')).text()
    expect(page).toContain('Rp49.000')
    expect(page).toContain('Baris &lt;dua&gt; &amp; tiga')
    expect((await (await call('/')).text()).match(/data-block=/g)).toHaveLength(3)

    expect((await read<OrderList>('/api/admin/kios/pesanan')).items.map((o) => [o.number, o.status, o.total])).toEqual([[FREE[0], 'paid', 0], [PENDING[0], 'pending', 49282], [PAID[0], 'paid', 88570]])
    expect(await read<OrderDetail>(`/api/admin/kios/pesanan/${PAID[0]}`)).toMatchObject({ subtotal: 98000, discount: 9800, uniqueCode: 370, total: 88570, addons: [], items: [{ title: 'E-Book Lama', price: 49000, quantity: 2 }] })
    expect((await read<VoucherList>('/api/admin/kios/voucher')).vouchers[0]).toMatchObject({ code: 'LAMA10', value: 10, used: 1 })
    expect(await (await call(`/pesanan/${PAID[0]}?s=${PAID[1]}`)).text()).toContain('Selamat belajar')
  })

  it('counts the orders paid before the upgrade as sold (TC-68)', async () => {
    const counts = () => inDb((s) => s.sql.exec<{ id: number; sold_count: number }>('SELECT id, sold_count FROM kios_products ORDER BY id').toArray().map((r) => r.sold_count))
    expect(await counts()).toEqual([2, 1, 0])
    const product = await read<Product>('/api/admin/kios/produk/1')
    expect((await call('/api/admin/kios/produk/1', { method: 'PUT', cookie: admin, body: { ...product, showSold: true } })).status).toBe(200)
    expect((await call(`/api/admin/kios/pesanan/${PENDING[0]}/aksi`, { method: 'POST', cookie: admin, body: { action: 'confirm' } })).status).toBe(200)
    forgetStorefront()
    expect(await (await call('/p/zshilbxdat31')).text()).toContain('3 terjual')
  })

  it('lets an old order be paid, downloaded, and reviewed (TC-55)', async () => {
    expect((await call(`/api/admin/kios/pesanan/${PENDING[0]}/aksi`, { method: 'POST', cookie: admin, body: { action: 'confirm' } })).status).toBe(200)
    await call('/api/kios/member/kode', { method: 'POST', body: { email: 'budi@example.com' } })
    const mail = await inDb((s) => s.sql.exec<{ text_body: string }>("SELECT text_body FROM mail_outbox WHERE ref = 'kios:buyer-code'").one().text_body)
    const entered = await call('/api/kios/member/masuk', { method: 'POST', body: { email: 'budi@example.com', code: /\b\d{6}\b/.exec(mail)![0] } })
    const cookie = entered.headers.get('Set-Cookie')!.split(';')[0]
    const ids = [...(await (await call('/member', { cookie })).text()).matchAll(/\/member\/unduh\/(\d+)/g)].map((m) => m[1])
    expect(ids).toHaveLength(3)
    for (const id of ids) expect(await (await call(`/member/unduh/${id}`, { cookie })).text()).toBe('isi berkas lama')
    expect((await call('/api/kios/member/ulasan/zshilbxdat31', { method: 'PUT', cookie, body: { rating: 5, body: 'Masih bagus', name: 'Budi' } })).status).toBe(200)
    forgetStorefront()
    expect(await (await call('/p/zshilbxdat31')).text()).toContain('Masih bagus')
  })
})
