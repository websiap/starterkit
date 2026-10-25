#!/usr/bin/env node
// Run only after stopping this project's dev/preview servers. Never contacts Cloudflare.
import { DatabaseSync } from 'node:sqlite'
import { readdir, mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { migrations } from '../src/server/migrations.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const tables = ['categories', 'posts'] // Parents before children.
const columns = {
  categories: ['id', 'name', 'slug'],
  posts: ['id', 'title', 'slug', 'content', 'status', 'created_at', 'updated_at', 'category_id'],
}
const usage = 'Usage: node scripts/migrate-d1.mjs [local-source.sqlite]\nStop all dev/preview servers first. Transfers local D1 into an empty local DB Durable Object only.'

async function sqliteFiles(directory) {
  const result = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) result.push(...await sqliteFiles(path))
    else if (entry.isFile() && entry.name !== 'metadata.sqlite' && /\.sqlite$/.test(entry.name)) result.push(path)
  }
  return result
}

const normalizedSql = sql => sql.match(/'(?:''|[^'])*'|\S/g)?.map(token => token.startsWith("'") ? token : token.toLowerCase()).join('')

function readSource(path) {
  const source = new DatabaseSync(path, { readOnly: true })
  const expected = new DatabaseSync(':memory:')
  try {
    source.exec('BEGIN') // One consistent read-only snapshot, including sqlite_sequence.
    expected.exec('PRAGMA foreign_keys = ON')
    for (const migration of migrations) expected.exec(migration)
    const integrity = source.prepare('PRAGMA integrity_check').all()
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') throw new Error('Source integrity_check failed.')
    if (source.prepare('PRAGMA foreign_key_check').all().length) throw new Error('Source contains broken foreign keys.')
    const schema = db => db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all()
    const actualSchema = schema(source)
    const canonicalSchema = schema(expected)
    for (const object of canonicalSchema) {
      const actual = actualSchema.find(item => item.type === object.type && item.name === object.name)
      if (!actual || normalizedSql(actual.sql) !== normalizedSql(object.sql)) throw new Error(`Source schema mismatch: ${object.name}.`)
    }
    for (const object of actualSchema) {
      if (canonicalSchema.some(item => item.type === object.type && item.name === object.name)) continue
      if (object.tbl_name === 'd1_migrations' || object.tbl_name.startsWith('_cf_')) continue
      throw new Error(`Unexpected source schema object: ${object.name}. Refusing to omit data.`)
    }
    const rows = {}
    for (const table of tables) {
      const statement = source.prepare(`SELECT ${columns[table].join(',')} FROM ${table} ORDER BY id`)
      statement.setReadBigInts(true)
      rows[table] = statement.all().map(row => columns[table].map(column => row[column]))
      for (const row of rows[table]) {
        for (const [index, column] of columns[table].entries()) {
          const value = row[index]
          if (column === 'category_id' && value === null) continue
          if (typeof value !== (column === 'id' || column === 'category_id' ? 'bigint' : 'string')) throw new Error(`Invalid source value: ${table}.${column}.`)
        }
      }
      const insert = expected.prepare(`INSERT INTO ${table} (${columns[table].join(',')}) VALUES (${columns[table].map(() => '?').join(',')})`)
      for (const row of rows[table]) insert.run(...row) // Recheck NOT NULL, CHECK, UNIQUE and FK constraints.
    }
    if (expected.prepare('PRAGMA foreign_key_check').all().length) throw new Error('Source rows violate foreign keys.')
    const sequenceQuery = source.prepare('SELECT name, seq FROM sqlite_sequence WHERE name IN (?, ?)')
    sequenceQuery.setReadBigInts(true)
    const sequences = sequenceQuery.all(...tables)
    for (const table of tables) {
      const entries = sequences.filter(entry => entry.name === table)
      const maximum = rows[table].reduce((max, row) => row[0] > max ? row[0] : max, 0n)
      if (entries.length > 1 || (maximum > 0n && entries.length !== 1) || entries.some(entry => typeof entry.seq !== 'bigint' || entry.seq < maximum || entry.seq < 0n)) {
        throw new Error(`Invalid sqlite_sequence for ${table}.`)
      }
    }
    return JSON.stringify({ rows, sequences }, (_, value) => typeof value === 'bigint' ? value.toString() : value)
  } finally {
    expected.close()
    source.close()
  }
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return console.log(usage)
  if (args.length > 1 || args[0]?.startsWith('-')) throw new Error(usage)
  console.warn('Stop all dev/preview/Wrangler servers before using this local-only transfer.')
  let source
  if (args.length) source = resolve(args[0])
  else {
    const candidates = await sqliteFiles(join(root, '.wrangler/state/v3/d1'))
    if (candidates.length !== 1) throw new Error(`Found ${candidates.length} local D1 SQLite files; supply exactly one explicit source path.\n${usage}`)
    source = candidates[0]
  }
  if (!(await stat(source)).isFile()) throw new Error('Source must be a local SQLite file.')
  const payload = readSource(source)
  await mkdir(join(root, '.wrangler'), { recursive: true })
  const temporary = await mkdtemp(join(root, '.wrangler/d1-transfer-'))
  const token = randomBytes(32).toString('hex')
  let child
  let exited
  let logs = ''
  const abort = new AbortController()
  const interrupt = () => abort.abort(new Error('Transfer interrupted; inspect target before retrying.'))
  process.on('SIGINT', interrupt)
  process.on('SIGTERM', interrupt)
  try {
    const worker = `import { Db as Database } from ${JSON.stringify('../' + relative(join(root, '.wrangler'), join(root, 'src/server/db.ts')))};
export class Db extends Database {
  async fetch(request) {
    if (request.headers.get('Authorization') !== 'Bearer ${token}' || request.method !== 'POST') return new Response('Forbidden', { status: 403 });
    const { rows, sequences } = await request.json();
    try {
      this.ctx.storage.transactionSync(() => {
        for (const table of ['categories', 'posts']) {
          if (this.sql.exec('SELECT 1 FROM ' + table + ' LIMIT 1').toArray().length || this.sql.exec('SELECT 1 FROM sqlite_sequence WHERE name = ? AND seq > 0', table).toArray().length) throw new Error('Target is not empty: ' + table);
        }
        const columns = ${JSON.stringify(columns)};
        for (const table of ['categories', 'posts']) {
          const names = columns[table];
          const placeholders = names.map(name => name === 'id' || name === 'category_id' ? 'CAST(? AS INTEGER)' : '?');
          for (const row of rows[table]) this.sql.exec('INSERT INTO ' + table + ' (' + names.join(',') + ') VALUES (' + placeholders.join(',') + ')', ...row);
        }
        for (const table of ['categories', 'posts']) this.sql.exec('DELETE FROM sqlite_sequence WHERE name = ?', table);
        for (const { name, seq } of sequences) this.sql.exec('INSERT INTO sqlite_sequence (name, seq) VALUES (?, CAST(? AS INTEGER))', name, seq);
        if (this.sql.exec('PRAGMA foreign_key_check').toArray().length) throw new Error('Imported foreign keys are invalid');
      });
      return Response.json({ imported: Object.fromEntries(Object.entries(rows).map(([table, entries]) => [table, entries.length])) });
    } catch (error) { return new Response(String(error), { status: 409 }); }
  }
}
export default { fetch(request, env) {
  if (request.headers.get('Authorization') !== 'Bearer ${token}') return new Response('Forbidden', { status: 403 });
  if (request.method === 'GET') return new Response('ready');
  return env.DB.get(env.DB.idFromName('main')).fetch(request);
} };
`
    await Promise.all([
      writeFile(join(temporary, 'worker.ts'), worker),
      writeFile(join(temporary, 'wrangler.json'), JSON.stringify({
        name: 'cobahono', main: './worker.ts', compatibility_date: '2025-08-03',
        durable_objects: { bindings: [{ name: 'DB', class_name: 'Db' }] },
        migrations: [{ tag: 'v1', new_sqlite_classes: ['Db'] }],
      })),
    ])
    const server = createServer()
    await new Promise((accept, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', accept) })
    const port = server.address().port
    await new Promise((accept, reject) => server.close(error => error ? reject(error) : accept()))
    child = spawn(process.execPath, [join(root, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--local', '--config', join(temporary, 'wrangler.json'), '--persist-to', join(root, '.wrangler/state'), '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', '0'], {
      cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false', BROWSER: 'none' },
    })
    child.once('error', error => { exited = error.message })
    child.once('exit', (code, signal) => { exited = `code ${code}, signal ${signal}` })
    for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { logs = (logs + data).slice(-16000) })
    const url = `http://127.0.0.1:${port}/`
    const headers = { Authorization: `Bearer ${token}` }
    const deadline = Date.now() + 60000
    for (;;) {
      abort.signal.throwIfAborted()
      if (exited) throw new Error(`Temporary Wrangler exited (${exited}).\n${logs}`)
      try {
        const response = await fetch(url, { headers, signal: AbortSignal.any([abort.signal, AbortSignal.timeout(1000)]) })
        if (response.ok && await response.text() === 'ready') break
      } catch { /* Wrangler may not yet be listening. */ }
      if (Date.now() > deadline) throw new Error(`Temporary Wrangler did not become ready.\n${logs}`)
      await delay(200, undefined, { signal: abort.signal })
    }
    const response = await fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: payload, signal: abort.signal })
    const result = await response.text()
    if (!response.ok) throw new Error(`Import rolled back: ${result}`)
    console.log(`Imported ${source} into local cobahono DB/main: ${result}`)
  } finally {
    try {
      if (child?.pid && !exited) {
        const killTimer = setTimeout(() => {
          try { process.kill(-child.pid, 'SIGKILL') } catch (error) { if (error.code !== 'ESRCH') console.error(error.message) }
        }, 5000)
        try {
          try { process.kill(-child.pid, 'SIGTERM') } catch (error) { if (error.code !== 'ESRCH') throw error }
          await new Promise(resolveExit => {
            if (exited) return resolveExit()
            child.once('exit', resolveExit)
          })
        } finally { clearTimeout(killTimer) }
      }
    } finally {
      process.off('SIGINT', interrupt)
      process.off('SIGTERM', interrupt)
      await rm(temporary, { recursive: true, force: true })
    }
  }
}

main().catch(error => {
  console.error(error.message)
  console.error('No remote state was accessed. If the bridge connection was interrupted, inspect local target state before retrying.')
  process.exitCode = 1
})
