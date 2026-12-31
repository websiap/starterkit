// Upgrade check: rewinds a fresh database to the exact schema of feedback/v0.6.3, fills accounts, settings, starter
// tables (including mcp_grants, which mcp_0004_token_names alters), and every feedback data table, applies the
// migrations added for 0.6.4, and proves every old row stays intact and visitor sign-in, portal, widget, and staff
// name hiding still work on the old data.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { listConnections } from '@/features/mcp/server'
import { applyMigrations, migrations } from '@/server/migrations'
import { visitorConversations, visitorThread } from './inbox'
import { getPost, listPosts } from './posts'
import { publicProduct } from './products'
import { findVisitor } from './visitors'

const NEW_MIGRATIONS = ['mcp_0004_token_names'] as const

const V063_MIGRATIONS = [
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
  'feedback_0001_core',
  'feedback_0002_help',
  'feedback_0003_inbox',
  'feedback_0004_agent',
  'feedback_0005_web',
  'feedback_0006_ai_prices',
  'feedback_0007_semantic',
  'feedback_0008_ai_tests',
  'mail_0001_outbox',
  'mcp_0001_grants',
  'mcp_0002_oauth',
  'mcp_0003_native_clients',
  '0002_notes',
  '0004_settings',
] as const

// Short-lived / external-index tables excluded from backup data checks:
// starter: auth_sessions, auth_attempts, auth_google_flows, backup_export_codes, mail_outbox,
//          mcp_access_tokens, mcp_refresh_tokens, mcp_consents, mcp_codes, mcp_native_clients
// feedback: fb_rate, fb_chunk_vectors, fb_vector_deletes
// notes: disabled in src/project/config.ts
// mcp_grants IS included because mcp_0004_token_names alters it.
const FEEDBACK_ROWLESS = ['fb_rate', 'fb_chunk_vectors', 'fb_vector_deletes'] as const
const FEEDBACK_FTS_SHADOW = (name: string) => name.startsWith('fb_posts_fts') || name.startsWith('fb_chunks_fts')

const SEEDED_TABLES: { name: string; orderBy: string }[] = [
  { name: 'users', orderBy: 'id' },
  { name: 'settings', orderBy: 'key' },
  { name: 'auth_google_identities', orderBy: 'sub' },
  { name: 'auth_recovery_codes', orderBy: 'code_hash' },
  { name: 'auth_verified_emails', orderBy: 'email, user_id' },
  { name: 'auth_google_waiting', orderBy: 'email' },
  { name: 'brand_assets', orderBy: 'name' },
  { name: 'mcp_grants', orderBy: 'id' },
  { name: 'fb_products', orderBy: 'id' },
  { name: 'fb_product_logos', orderBy: 'product_id' },
  { name: 'fb_visitors', orderBy: 'id' },
  { name: 'fb_visitor_tokens', orderBy: 'token_hash' },
  { name: 'fb_boards', orderBy: 'id' },
  { name: 'fb_posts', orderBy: 'id' },
  { name: 'fb_votes', orderBy: 'post_id, visitor_id' },
  { name: 'fb_comments', orderBy: 'id' },
  { name: 'fb_jobs', orderBy: 'id' },
  { name: 'fb_collections', orderBy: 'id' },
  { name: 'fb_articles', orderBy: 'id' },
  { name: 'fb_article_votes', orderBy: 'article_id, visitor_id' },
  { name: 'fb_chunks', orderBy: 'id' },
  { name: 'fb_changelog', orderBy: 'id' },
  { name: 'fb_changelog_posts', orderBy: 'changelog_id, post_id' },
  { name: 'fb_conversations', orderBy: 'id' },
  { name: 'fb_messages', orderBy: 'id' },
  { name: 'fb_agent_runs', orderBy: 'id' },
  { name: 'fb_rules', orderBy: 'id' },
  { name: 'fb_web_sites', orderBy: 'id' },
  { name: 'fb_web_pages', orderBy: 'id' },
  { name: 'fb_ai_prices', orderBy: 'model' },
  { name: 'fb_semantic', orderBy: 'id' },
  { name: 'fb_ai_tests', orderBy: 'id' },
]

const recorded = (sql: SqlStorage) =>
  sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid').toArray().map(row => row.name)

const columnNames = (sql: SqlStorage, table: string) =>
  sql.exec<{ name: string }>(`PRAGMA table_info(${table})`).toArray().map(row => row.name)

const readRows = (sql: SqlStorage, table: string, orderBy: string) =>
  sql.exec<Record<string, SqlStorageValue>>(`SELECT * FROM ${table} ORDER BY ${orderBy}`).toArray()

const feedbackDataTables = (sql: SqlStorage) =>
  sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'fb_%' ORDER BY name")
    .toArray()
    .map(row => row.name)
    .filter(name => !(FEEDBACK_ROWLESS as readonly string[]).includes(name) && !FEEDBACK_FTS_SHADOW(name))

function inFreshDb<R>(callback: (storage: DurableObjectStorage) => R) {
  return runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, state) => callback(state.storage))
}

describe('upgrade from feedback/v0.6.3 to 0.6.4', () => {
  it('keeps every account, setting, MCP grant, and feedback row intact and preserves visitor/portal/widget behavior', async () => {
    const result = await inFreshDb(storage => {
      const sql = storage.sql
      const now = 1_767_000_000_000
      const iso = '2026-12-29T08:00:00.000Z'
      const hash = (ch: string) => ch.repeat(64)
      const guestToken = hash('1')
      const ssoToken = hash('2')

      // Rewind a fresh database to the exact schema created by feedback/v0.6.3.
      sql.exec('ALTER TABLE mcp_grants DROP COLUMN name')
      for (const name of NEW_MIGRATIONS) {
        sql.exec('DELETE FROM _migrations WHERE name = ?', name)
      }

      const beforeMigrations = recorded(sql)
      const beforeMcpGrantHasName = columnNames(sql, 'mcp_grants').includes('name')
      const fbTables = feedbackDataTables(sql)

      // Starter tables: accounts (custom display name, empty display name, display name == username), settings, auth, brand, mcp_grants.
      sql.exec(
        `INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at, display_name, avatar_url, display_name_custom, profile_email)
         VALUES (1, 'rahasia_admin', 'pbkdf2$admin', 'admin', 0, 1, ?, 'Siti Rahma', '', 1, 'siti@contoh.id'),
                (2, 'rahasia_kosong', 'pbkdf2$member1', 'member', 0, 1, ?, '', 0, 0, ''),
                (3, 'rahasia_sama', 'pbkdf2$member2', 'member', 0, 1, ?, 'rahasia_sama', '', 0, ''),
                (4, 'menunggu_google', 'no-password', 'member', 0, 1, ?, '', '', 0, 'baru@contoh.id')`,
        iso, iso, iso, iso,
      )
      sql.exec(
        `INSERT INTO settings (key, value, updated_at, updated_by)
         VALUES ('site.title', '"Feedback Kami"', ?, 1),
                ('mcp.enabled', 'true', ?, 1),
                ('feedback.aiBaseUrl', '"https://api.contoh.id/v1"', ?, 1),
                ('feedback.aiModel', '"model-lama"', ?, 1)`,
        iso, iso, iso, iso,
      )
      sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('google-sub-1', 1)")
      sql.exec('INSERT INTO auth_recovery_codes (code_hash, used_at) VALUES (?, ?)', hash('a'), now)
      sql.exec("INSERT INTO auth_verified_emails (email, user_id, google) VALUES ('siti@contoh.id', 1, 1)")
      sql.exec("INSERT INTO auth_google_waiting (email, user_id) VALUES ('baru@contoh.id', 4)")
      sql.exec('INSERT INTO brand_assets (name, content_type, bytes, version) VALUES (?, ?, ?, ?)',
        'logo-light', 'image/png', new Uint8Array([137, 80, 78, 71]), 2)
      sql.exec(
        `INSERT INTO mcp_grants (id, user_id, client_id, resource, scopes, config_fp, user_fp, created_at, idle_expires_at, expires_at, revoked_at, last_refreshed_at)
         VALUES (1, 1, 'https://claude.ai/oauth/mcp-oauth-client-metadata', 'https://feedback.contoh.id/mcp', 'mcp:read mcp:write', ?, ?, ?, ?, ?, NULL, ?)`,
        hash('c'), hash('u'), now, now + 86_400_000, now + 2_592_000_000, now,
      )

      // Feedback tables: product, logo, visitors (guest & SSO), tokens, boards, posts, votes, comments, jobs.
      sql.exec(
        `INSERT INTO fb_products (id, slug, name, widget_domains, sso_secret, ai_enabled, ai_model, settings, position, archived_at, created_at, updated_at)
         VALUES (1, 'kasir-belugro', 'Kasir Belugro', 'https://app.contoh.id', 'enc:secret', 1, 'gpt-test', '{"color":"#2563eb","allowGuests":true,"ssoLoginUrl":"https://app.contoh.id/masuk"}', 1, NULL, ?, ?)`,
        now, now,
      )
      sql.exec('INSERT INTO fb_product_logos (product_id, content_type, bytes, version) VALUES (1, ?, ?, 1)',
        'image/png', new Uint8Array([137, 80, 78, 71, 13, 10]))
      sql.exec(
        `INSERT INTO fb_visitors (id, product_id, kind, external_id, name, email, avatar_url, merged_into, created_at, last_seen_at)
         VALUES (1, 1, 'guest', NULL, 'Tamu Lama', '', '', NULL, ?, ?),
                (2, 1, 'sso', 'ext-123', 'Budi Santoso', 'budi@contoh.id', 'https://contoh.id/budi.png', NULL, ?, ?)`,
        now, now, now, now,
      )
      sql.exec(
        `INSERT INTO fb_visitor_tokens (token_hash, visitor_id, created_at, last_seen_at)
         VALUES (?, 1, ?, ?), (?, 2, ?, ?)`,
        guestToken, now, now, ssoToken, now, now,
      )
      sql.exec(
        `INSERT INTO fb_boards (id, product_id, slug, name, description, position, is_public, accepts_posts, created_at)
         VALUES (1, 1, 'fitur', 'Permintaan Fitur', 'Ide baru', 1, 1, 1, ?)`,
        now,
      )
      sql.exec(
        `INSERT INTO fb_posts (id, product_id, board_id, slug, title, body, status, status_changed_at, author_visitor_id, author_user_id, source, merged_into, pinned, vote_count, comment_count, created_at, updated_at, conversation_id)
         VALUES (1, 1, 1, 'cetak-struk-pdf', 'Cetak struk ke PDF', 'Mohon tambahkan tombol simpan PDF.', 'planned', ?, 2, NULL, 'portal', NULL, 1, 1, 3, ?, ?, NULL),
                (2, 1, 1, 'pengumuman-tim', 'Pembaruan antrean', 'Dari tim internal.', 'review', ?, NULL, 2, 'staff', NULL, 0, 0, 0, ?, ?, NULL)`,
        now, now, now, now, now, now,
      )
      sql.exec('INSERT INTO fb_votes (post_id, visitor_id, created_at) VALUES (1, 2, ?)', now)
      sql.exec(
        `INSERT INTO fb_comments (id, post_id, parent_id, author_kind, author_visitor_id, author_user_id, body, internal, created_at, edited_at, deleted_at)
         VALUES (1, 1, NULL, 'staff', NULL, 1, 'Kami jadwalkan bulan depan.', 0, ?, NULL, NULL),
                (2, 1, NULL, 'staff', NULL, 2, 'Terima kasih sarannya.', 0, ?, NULL, NULL),
                (3, 1, NULL, 'staff', NULL, 3, 'Sedang diuji.', 0, ?, NULL, NULL),
                (4, 1, NULL, 'staff', NULL, 1, 'Catatan internal tim.', 1, ?, NULL, NULL)`,
        now, now, now, now,
      )
      sql.exec(
        `INSERT INTO fb_jobs (id, product_id, kind, run_at, payload, attempts, last_error)
         VALUES (1, 1, 'snooze_wake', ?, '{"conversation":1}', 0, NULL)`,
        now + 3_600_000,
      )

      // Help center, chunks, changelog.
      sql.exec(
        `INSERT INTO fb_collections (id, product_id, slug, name, description, position, is_public, created_at)
         VALUES (1, 1, 'mulai', 'Mulai', 'Langkah pertama', 1, 1, ?)`,
        now,
      )
      sql.exec(
        `INSERT INTO fb_articles (id, product_id, collection_id, slug, title, summary, body, status, ai_allowed, position, helpful_yes, helpful_no, created_at, updated_at, published_at)
         VALUES (1, 1, 1, 'cara-cetak', 'Cara cetak struk', 'Panduan singkat cetak.', '## Printer\nPilih printer bluetooth.', 'published', 1, 1, 3, 0, ?, ?, ?)`,
        now, now, now,
      )
      sql.exec('INSERT INTO fb_article_votes (article_id, visitor_id, helpful, created_at) VALUES (1, 2, 1, ?)', now)
      sql.exec(
        `INSERT INTO fb_chunks (id, product_id, source, source_id, heading, text, position)
         VALUES (1, 1, 'article', 1, 'Cara cetak struk › Printer', 'Pilih printer bluetooth.', 1),
                (2, 1, 'web', 1, 'Panduan Web', 'Isi panduan dari website.', 1)`,
      )
      sql.exec(
        `INSERT INTO fb_changelog (id, product_id, slug, version, title, body, status, published_at, created_by, created_at, updated_at)
         VALUES (1, 1, 'versi-1-2', '1.2', 'Ekspor PDF', 'Struk bisa disimpan sebagai PDF.', 'published', ?, 1, ?, ?)`,
        now, now, now,
      )
      sql.exec('INSERT INTO fb_changelog_posts (changelog_id, post_id) VALUES (1, 1)')

      // Support rules, conversation, messages, agent run.
      sql.exec(
        `INSERT INTO fb_rules (id, product_id, title, when_text, instruction, enabled, position, created_at)
         VALUES (1, 1, 'Refund', 'Pengunjung meminta pengembalian dana', 'Teruskan ke tim.', 1, 1, ?)`,
        now,
      )
      sql.exec(
        `INSERT INTO fb_conversations (id, product_id, visitor_id, status, subject, last_seq, last_message_at, last_visitor_seq, visitor_read_seq, staff_read_seq, snooze_until, handoff_reason, takeover_by, takeover_pending_since, page_url, page_title, created_at, closed_at, handoff_rule_id)
         VALUES (1, 1, 2, 'open', 'Printer tidak tersambung', 4, ?, 1, 1, 4, NULL, 'refund', 1, NULL, 'https://app.contoh.id/kasir', 'Kasir', ?, NULL, 1)`,
        now, now,
      )
      sql.exec('UPDATE fb_posts SET conversation_id = 1 WHERE id = 1')
      sql.exec(
        `INSERT INTO fb_messages (id, conversation_id, seq, role, author_user_id, client_id, body, cards, files, created_at)
         VALUES (1, 1, 1, 'visitor', NULL, 'msg-1', 'Printer saya mati.', '[]', '[]', ?),
                (2, 1, 2, 'staff', 1, 'msg-2', 'Coba nyalakan ulang.', '[]', '[]', ?),
                (3, 1, 3, 'staff', 2, 'msg-3', 'Atau cek kabel USB.', '[]', '[]', ?),
                (4, 1, 4, 'note', 1, 'msg-4', 'Catatan internal percakapan.', '[]', '[]', ?)`,
        now, now, now, now,
      )
      sql.exec(
        `INSERT INTO fb_agent_runs (id, product_id, conversation_id, status, started_at, ended_at, model, tokens_in, tokens_out, tool_calls, handoff, post_id, error)
         VALUES (1, 1, 1, 'done', ?, ?, 'gpt-test', 120, 45, 1, 1, 1, NULL)`,
        now, now + 1000,
      )

      // Websites, AI prices, semantic state, AI test tokens.
      sql.exec(
        `INSERT INTO fb_web_sites (id, product_id, url, host, status, crawl, robots, delay_ms, page_count, error, crawled_at, next_crawl_at, created_at)
         VALUES (1, 1, 'https://bantuan.contoh.id', 'bantuan.contoh.id', 'idle', 1, '[]', 1000, 1, NULL, ?, ?, ?)`,
        now, now + 604_800_000, now,
      )
      sql.exec(
        `INSERT INTO fb_web_pages (id, site_id, product_id, url, title, hash, status, seen_crawl, error, fetched_at)
         VALUES (1, 1, 1, 'https://bantuan.contoh.id/printer', 'Panduan Web', 'deadbeef', 'done', 1, NULL, ?)`,
        now,
      )
      sql.exec(
        "INSERT INTO fb_ai_prices (model, input_per_m, output_per_m, updated_at) VALUES ('gpt-test', 1.5, 6.0, ?)",
        now,
      )
      sql.exec(
        "UPDATE fb_semantic SET enabled = 0, error = 'contoh error lama', error_at = ?, synced_at = ? WHERE id = 1",
        now, now,
      )
      sql.exec(
        "INSERT INTO fb_ai_tests (id, product_id, model, tokens_in, tokens_out, created_at) VALUES (1, 1, 'gpt-test', 80, 30, ?)",
        now,
      )

      const before = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))
      const ftsBefore = {
        posts: sql.exec<{ n: number }>('SELECT count(*) AS n FROM fb_posts_fts').one().n,
        chunks: sql.exec<{ n: number }>('SELECT count(*) AS n FROM fb_chunks_fts').one().n,
      }

      // Apply the new migrations from 0.6.3 -> 0.6.4, and verify rerunning is a no-op.
      applyMigrations(storage)
      applyMigrations(storage)

      const afterMigrations = recorded(sql)
      const after = Object.fromEntries(SEEDED_TABLES.map(({ name, orderBy }) => [name, readRows(sql, name, orderBy)]))
      const ftsAfter = {
        posts: sql.exec<{ n: number }>('SELECT count(*) AS n FROM fb_posts_fts').one().n,
        chunks: sql.exec<{ n: number }>('SELECT count(*) AS n FROM fb_chunks_fts').one().n,
      }

      // Old data still works across visitor sign-in, portal, widget, staff name hiding, and MCP connections list.
      const ssoVisitor = findVisitor(sql, 1, ssoToken)
      const guestVisitor = findVisitor(sql, 1, guestToken)
      const wrongProductVisitor = findVisitor(sql, 99, ssoToken)
      const product = publicProduct(sql, 'kasir-belugro')
      const portalList = listPosts(sql, 1, { boardId: null, status: null, sort: 'votes', search: '', cursor: null }, { kind: 'public', tokenHash: ssoToken })
      const portalPost = getPost(sql, 1, { slug: 'cetak-struk-pdf' }, { kind: 'public', tokenHash: ssoToken })
      const staffPost = getPost(sql, 1, { slug: 'pengumuman-tim' }, { kind: 'public', tokenHash: null })
      const widgetList = visitorConversations(sql, 1, ssoToken)
      const widgetThread = visitorThread(sql, 1, ssoToken, 1, 0)
      const mcpList = listConnections(sql, 1, now + 1000)

      return {
        beforeMigrations,
        beforeMcpGrantHasName,
        afterMigrations,
        fbTables,
        before,
        after,
        ftsBefore,
        ftsAfter,
        checks: { ssoVisitor, guestVisitor, wrongProductVisitor, product, portalList, portalPost, staffPost, widgetList, widgetThread, mcpList },
      }
    })

    // Guard against forgetting any feedback data table when a future migration adds one.
    expect(result.fbTables).toEqual(
      SEEDED_TABLES.map(table => table.name).filter(name => name.startsWith('fb_')).sort(),
    )
    expect(new Set(result.beforeMigrations)).toEqual(new Set(V063_MIGRATIONS))
    expect(result.beforeMigrations.length).toBe(V063_MIGRATIONS.length)
    expect(result.beforeMcpGrantHasName).toBe(false)

    expect(new Set(result.afterMigrations)).toEqual(new Set(migrations.map(m => m.name)))
    expect(result.afterMigrations.length).toBe(migrations.length)
    expect(result.afterMigrations.slice(0, result.beforeMigrations.length)).toEqual(result.beforeMigrations)
    expect(new Set(result.afterMigrations.slice(result.beforeMigrations.length))).toEqual(new Set(NEW_MIGRATIONS))

    for (const { name } of SEEDED_TABLES) {
      expect(result.before[name]!.length, `${name} should be seeded`).toBeGreaterThan(0)
      if (name === 'mcp_grants') {
        expect(result.after[name], name).toEqual(result.before[name]!.map(grant => ({ ...grant, name: '' })))
      } else {
        expect(result.after[name], name).toEqual(result.before[name])
      }
    }
    expect(result.ftsAfter).toEqual(result.ftsBefore)
    expect(result.ftsAfter).toEqual({ posts: 2, chunks: 2 })

    // Old visitor tokens, portal, widget, and MCP grants remain readable after upgrade; staff usernames stay hidden.
    expect(result.checks.ssoVisitor).toEqual({ id: 2, kind: 'sso' })
    expect(result.checks.guestVisitor).toEqual({ id: 1, kind: 'guest' })
    expect(result.checks.wrongProductVisitor).toBeNull()
    expect(result.checks.product?.slug).toBe('kasir-belugro')
    expect(result.checks.portalList?.posts.map(post => post.slug)).toContain('cetak-struk-pdf')

    expect(result.checks.staffPost?.author?.name).toBe('Kasir Belugro')
    expect(result.checks.portalPost?.comments.map(comment => comment.author.name)).toEqual([
      'Siti Rahma',
      'Kasir Belugro',
      'Kasir Belugro',
    ])
    expect(result.checks.portalPost?.comments.some(comment => comment.internal)).toBe(false)

    expect(result.checks.widgetList).toHaveLength(1)
    expect(result.checks.widgetThread?.messages.map(message => ({ role: message.role, author: message.author }))).toEqual([
      { role: 'visitor', author: null },
      { role: 'staff', author: 'Siti Rahma' },
      { role: 'staff', author: 'Kasir Belugro' },
    ])
    const visitorPayload = JSON.stringify({ portalPost: result.checks.portalPost, staffPost: result.checks.staffPost, widgetThread: result.checks.widgetThread })
    expect(visitorPayload).not.toContain('rahasia_admin')
    expect(visitorPayload).not.toContain('rahasia_kosong')
    expect(visitorPayload).not.toContain('rahasia_sama')

    expect(result.checks.mcpList).toHaveLength(1)
    expect(result.checks.mcpList[0]).toMatchObject({ id: 1, client: 'Claude', manual: false, scopes: ['mcp:read', 'mcp:write'] })
  })
})
