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

const read = async <T>(path: string) => (await call(path, { cookie: admin })).json<T>()

describe('a store of v0.1.0', () => {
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

// Upgrade check: rewinds a fresh database to the exact schema of kioslink/v0.2.1, fills accounts, settings, starter
// tables (including mcp_grants altered by mcp_0004_token_names and mail_outbox), and every kios table (including buyer
// codes and sessions), applies mcp_0004_token_names, and proves every old row stays intact.
const V021_NEW_MIGRATIONS = ['mcp_0004_token_names'] as const
const V021_MIGRATIONS = [
  '0001_auth',
  '0003_users_created_at',
  'auth_0001_google_login',
  'auth_0002_display_name',
  'auth_0003_profile',
  'auth_0004_profile_email',
  'auth_0005_recovery_codes',
  'auth_0006_verified_emails',
  'auth_0007_google_waiting',
  'backup_0001_export_codes',
  'brand_0001_assets',
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  'mcp_0003_native_clients',
  '0002_notes',
  '0004_settings',
  'kios_0001_pages',
  'kios_0002_products',
  'kios_0003_orders',
  'kios_0004_online',
  'kios_0005_buyers',
  'kios_0006_vouchers',
  'kios_0007_stats',
  'kios_0008_flash_sales',
  'kios_0009_addons',
  'kios_0010_descriptions',
  'kios_0011_import',
  'kios_0012_reviews',
  'kios_0013_review_holds',
  'kios_0014_sold',
  'kios_0015_product_video',
] as const

const V021_SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'auth_google_waiting', orderBy: 'email' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mail_outbox', orderBy: 'id' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'kios_profile', orderBy: 'id' },
  { name: 'kios_pages', orderBy: 'id' },
  { name: 'kios_blocks', orderBy: 'id' },
  { name: 'kios_products', orderBy: 'id' },
  { name: 'kios_product_files', orderBy: 'id' },
  { name: 'kios_bank_accounts', orderBy: 'id' },
  { name: 'kios_orders', orderBy: 'id' },
  { name: 'kios_order_items', orderBy: 'id' },
  { name: 'kios_order_events', orderBy: 'id' },
  { name: 'kios_online_payments', orderBy: 'id' },
  { name: 'kios_buyer_codes', orderBy: 'email' },
  { name: 'kios_buyer_sessions', orderBy: 'hash' },
  { name: 'kios_vouchers', orderBy: 'id' },
  { name: 'kios_voucher_products', orderBy: 'voucher_id, product_id' },
  { name: 'kios_stats_daily', orderBy: 'day, kind, target' },
  { name: 'kios_flash_sales', orderBy: 'id' },
  { name: 'kios_product_addons', orderBy: 'id' },
  { name: 'kios_addon_files', orderBy: 'id' },
  { name: 'kios_order_addons', orderBy: 'order_id, addon_id' },
  { name: 'kios_reviews', orderBy: 'id' },
  { name: 'kios_review_holds', orderBy: 'product_id, email' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map((row) => row.name)
const tableRows = (sql: SqlStorage, name: string, orderBy: string) =>
  sql.exec(`SELECT * FROM ${name} ORDER BY ${orderBy}`).toArray()
const kiosTablesIn = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'kios_%' ORDER BY name")
    .toArray().map((row) => row.name)

describe('a store of v0.2.1', () => {
  it('upgrades to v0.2.2 and keeps every row across all plugin tables', async () => {
    forgetStorefront()
    const v021List = V021_MIGRATIONS.map((name) => {
      const migration = migrations.find((m) => m.name === name)
      if (!migration) throw new Error(`Missing migration ${name}`)
      return migration
    })
    const result = await inDb(async (storage) => {
      await storage.deleteAll()
      applyMigrations(storage, v021List)
      const { sql } = storage
      const at = 1798600000000
      const iso = '2026-12-30T10:00:00.000Z'
      const h = (ch: string) => ch.repeat(64)

      // Every kios table in the schema must be covered here.
      const coveredKios = V021_SEEDED_TABLES.map((t) => t.name).filter((n) => n.startsWith('kios_')).sort()
      expect(kiosTablesIn(sql)).toEqual(coveredKios)
      // The new column does not exist yet on v0.2.1.
      const grantColsBefore = sql.exec<{ name: string }>('PRAGMA table_info(mcp_grants)').toArray().map((r) => r.name)
      expect(grantColsBefore).not.toContain('name')

      // Starter accounts and auth tables.
      sql.exec(
        `INSERT INTO users(id,username,password_hash,role,must_change_password,active,created_at,display_name,avatar_url,display_name_custom,profile_email)
         VALUES (1,'pemilik','pbkdf2$100000$aa$bb','admin',0,1,?,'Dina','',1,'dina@toko.test'),
                (2,'asisten','!google-only','member',0,1,?,'Sari','',0,'sari@gmail.com'),
                (3,'menunggu','!google-only','member',0,1,?,'Rani','',0,'rani@gmail.com')`,
        iso, iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities(sub,user_id) VALUES('google-sub-2',2)")
      sql.exec('INSERT INTO auth_recovery_codes(code_hash,used_at) VALUES(?,?)', h('a'), at)
      sql.exec("INSERT INTO auth_verified_emails(email,user_id,google) VALUES('sari@gmail.com',2,1)")
      sql.exec("INSERT INTO auth_google_waiting(email,user_id) VALUES('rani@gmail.com',3)")

      // Settings, brand assets, mail outbox, and an existing MCP grant (altered by mcp_0004_token_names).
      sql.exec(
        `INSERT INTO settings(key,value,updated_at,updated_by) VALUES
         ('site.title','"Kios Dina"',?,1),
         ('kios.notifyEmail','"pesanan@toko.test"',?,1),
         ('kios.timezone','"Asia/Jakarta"',?,1)`,
        iso, iso, iso,
      )
      sql.exec("INSERT INTO brand_assets(name,content_type,bytes,version) VALUES('logo','image/png',X'89504E47',1)")
      sql.exec(
        `INSERT INTO mail_outbox(id,to_address,subject,text_body,html_body,ref,status,attempts,last_error,next_attempt_at,claimed_at,created_at,sent_at)
         VALUES (1,'budi@example.com','Pesanan lunas','','','kios:order:1:paid','sent',1,NULL,?,NULL,?,?),
                (2,'andi@example.com','Menunggu bayar','Bayar sebelum besok',NULL,'kios:order:2:pending','failed',6,'Connection refused',?,NULL,?,NULL)`,
        at, at, at, at + 3600_000, at,
      )
      sql.exec(
        `INSERT INTO mcp_grants(id,user_id,client_id,resource,scopes,config_fp,user_fp,created_at,idle_expires_at,expires_at,revoked_at,last_refreshed_at)
         VALUES (1,1,'https://claude.ai/oauth/mcp-oauth-client-metadata','https://kios.test/mcp','mcp:read',?,?,?, ?,?,NULL,?)`,
        h('b'), h('c'), at, at + 7 * 86_400_000, at + 30 * 86_400_000, at,
      )

      // Store profile, pages, blocks.
      sql.exec(
        `UPDATE kios_profile SET name='Kios Dina',about='Produk digital pilihan',avatar_key='i-avatar',banner_key='i-banner',
         social='[{"kind":"instagram","url":"https://instagram.com/dina"}]',theme='{"preset":"sage"}',updated_at=? WHERE id=1`,
        at,
      )
      sql.exec(`INSERT INTO kios_pages(id,slug,title,position,visible,home,created_at) VALUES(2,'kelas','Kelas',1,1,0,${at})`)
      sql.exec(
        `INSERT INTO kios_blocks(id,page_id,type,position,visible,highlight,wiggle,show_from,show_until,data,product_id,created_at,updated_at)
         VALUES (1,1,'text',0,1,0,0,NULL,NULL,'{"html":"<p>Halo</p>"}',NULL,${at},${at}),
                (2,1,'product',1,1,1,0,NULL,NULL,'{}',1,${at},${at}),
                (3,2,'video',0,1,0,0,NULL,NULL,'{"url":"https://www.youtube.com/watch?v=dQw4w9WgXcQ","provider":"youtube","videoId":"dQw4w9WgXcQ"}',NULL,${at},${at})`,
      )

      // Products, files, flash sales, add-ons, add-on files.
      sql.exec(
        `INSERT INTO kios_products(id,code,title,description,description_html,image_key,price_type,price,compare_price,min_price,suggested_price,stock,max_per_order,button_label,layout,ask_name,ask_phone,questions,success_message,deleted_at,created_at,updated_at,addon_required,source_ref,import_notes,show_reviews,review_count,review_sum,show_sold,sold_count,video_url)
         VALUES (1,'abcd1234efgh','E-Book Desain','Teks biasa','<p>Teks <strong>kaya</strong></p>','i-prod1','fixed',75000,100000,0,0,10,5,'Beli Sekarang','default','required','on','[{"label":"Tingkat","required":true,"choices":["Pemula","Mahir"]}]','Terima kasih!',NULL,${at},${at},0,'lynk:blk1',NULL,1,1,5,1,2,'https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
                (2,'wxyz5678ijkl','Template Notion','','<p>Template</p>',NULL,'fixed',30000,NULL,0,0,NULL,NULL,'Ambil','grid','off','off','[]','',NULL,${at},${at},0,NULL,NULL,1,0,0,0,0,'')`,
      )
      sql.exec(
        `INSERT INTO kios_product_files(id,product_id,position,kind,name,file_key,url,size)
         VALUES (1,1,0,'upload','desain.pdf','d-abc123',NULL,1024),
                (2,2,0,'link','Salin Template',NULL,'https://notion.example.com/tpl',NULL)`,
      )
      sql.exec(
        `INSERT INTO kios_flash_sales(id,product_id,price,starts_at,ends_at,quota,sold,created_at,updated_at)
         VALUES (1,1,50000,${at - 3600_000},${at + 86_400_000},20,1,${at},${at})`,
      )
      sql.exec(
        `INSERT INTO kios_product_addons(id,product_id,position,name,description,price,removed_at)
         VALUES (1,1,0,'Bonus Ikon','100 ikon SVG',15000,NULL)`,
      )
      sql.exec(
        `INSERT INTO kios_addon_files(id,addon_id,position,kind,name,file_key,url,size)
         VALUES (1,1,0,'upload','ikon.zip','d-addon1',NULL,2048)`,
      )

      // Bank accounts, vouchers, orders, items, add-ons, events, online payments.
      sql.exec("INSERT INTO kios_bank_accounts(id,position,bank,name,number) VALUES(1,0,'BCA','Dina','1234567890')")
      sql.exec(
        `INSERT INTO kios_vouchers(id,name,code,kind,value,max_amount,min_total,quota,start_day,end_day,shown,created_at,updated_at)
         VALUES (1,'Promo Akhir Tahun','HEMAT10','percent',10,15000,20000,50,'2026-12-01','2026-12-31',1,${at},${at})`,
      )
      sql.exec('INSERT INTO kios_voucher_products(voucher_id,product_id) VALUES(1,1)')
      sql.exec(
        `INSERT INTO kios_orders(id,number,secret,email,name,phone,answers,subtotal,discount,voucher_code,unique_code,total,method,bank,status,report,note,stock_held,stock_short,expires_at,paid_at,created_at,updated_at,voucher_id)
         VALUES (1,'KL-261230-0001','aaaaaaaaaaaaaaaaaaaaaaaa','budi@example.com','Budi','08123456789','[{"label":"Tingkat","answer":"Pemula"}]',65000,6500,'HEMAT10',0,58500,'online',NULL,'paid',NULL,'Lunas lewat QRIS',1,0,${at + 3600_000},${at},${at},${at},1),
                (2,'KL-261230-0002','bbbbbbbbbbbbbbbbbbbbbbbb','andi@example.com','Andi','','[]',75000,0,'',245,75245,'transfer','{"bank":"BCA","name":"Dina","number":"1234567890"}','reported','{"sender":"Andi","bank":"BCA","at":${at}}','',1,0,${at + 86_400_000},NULL,${at},${at},NULL)`,
      )
      sql.exec(
        `INSERT INTO kios_order_items(id,order_id,product_id,title,price,quantity,sale_id)
         VALUES (1,1,1,'E-Book Desain',50000,1,1),
                (2,2,1,'E-Book Desain',75000,1,NULL)`,
      )
      sql.exec("INSERT INTO kios_order_addons(order_id,addon_id,name,price) VALUES(1,1,'Bonus Ikon',15000)")
      sql.exec(
        `INSERT INTO kios_order_events(id,order_id,type,detail,at)
         VALUES (1,1,'created','Pesanan dibuat',${at}),
                (2,1,'paid','Duitku confirmed',${at})`,
      )
      sql.exec(
        `INSERT INTO kios_online_payments(id,order_id,merchant_order_id,amount,status,reference,payment_url,origin,expires_at,check_at,checks,created_at,paid_at)
         VALUES (1,1,'KL-261230-0001-1',58500,'paid','DS12345','https://passport.duitku.com/pay/DS12345','https://kios.test',${at + 3600_000},NULL,2,${at},${at})`,
      )

      // Buyer codes & sessions, stats, reviews, review holds.
      sql.exec("INSERT INTO kios_buyer_codes(email,code_hash,tries,expires_at) VALUES('andi@example.com',?,0,?)", h('d'), at + 600_000)
      sql.exec("INSERT INTO kios_buyer_sessions(hash,email,created_at,expires_at) VALUES(?,'budi@example.com',?,?)", h('e'), at, at + 86_400_000)
      sql.exec("INSERT INTO kios_stats_daily(day,kind,target,count) VALUES('2026-12-30','page',1,12),('2026-12-30','product',1,5),('2026-12-30','block',2,4)")
      sql.exec(
        `INSERT INTO kios_reviews(id,product_id,order_id,email,rating,body,name,reply,replied_at,hidden,created_at,updated_at)
         VALUES (1,1,1,'budi@example.com',5,'Sangat jelas!','Budi','Terima kasih kembali',${at},0,${at},${at})`,
      )
      sql.exec("INSERT INTO kios_review_holds(product_id,email) VALUES(2,'spam@example.com')")

      expect(sql.exec('PRAGMA foreign_key_check').toArray()).toEqual([])
      const beforeMigrations = recorded(sql)
      const before = Object.fromEntries(V021_SEEDED_TABLES.map(({ name, orderBy }) => [name, tableRows(sql, name, orderBy)]))

      // Upgrade v0.2.1 -> v0.2.2, then run again to verify idempotency.
      applyMigrations(storage)
      applyMigrations(storage)
      expect(sql.exec('PRAGMA foreign_key_check').toArray()).toEqual([])

      const afterMigrations = recorded(sql)
      const after = Object.fromEntries(V021_SEEDED_TABLES.map(({ name, orderBy }) => [name, tableRows(sql, name, orderBy)]))
      invalidateStorefront(sql)
      return { beforeMigrations, afterMigrations, before, after }
    })

    expect(new Set(result.beforeMigrations)).toEqual(new Set(V021_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V021_MIGRATIONS.length)
    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map((m) => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(V021_NEW_MIGRATIONS))

    for (const { name } of V021_SEEDED_TABLES) {
      if (name === 'mcp_grants') {
        expect(result.after[name], name).toEqual(result.before[name]!.map((grant) => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }
  })
})
