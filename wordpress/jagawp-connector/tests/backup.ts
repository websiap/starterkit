// Backups (SPEC section 12, TC-36) against the local WordPress and the local S3 server (RustFS, wordpress/dev):
// this script plays the dashboard with the same functions its Durable Object uses (src/features/sitebackup/run.ts),
// runs whole backups through `backup_step`, and checks what lands in the bucket.
//   bun wordpress/jagawp-connector/tests/backup.ts
import { createHmac } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { buildCommand } from '../../../src/features/sites/protocol'
import { backupFolder, completeUploads, listSite, parseIndex, parseManifest, presignNeeds, readObject, requiredObjects, siteFolder, type Need, type Uploads } from '../../../src/features/sitebackup/run'
import { s3Fetch, type S3Config } from '../../../src/features/sitebackup/s3'
import { check, enrol, keyPair, run, send, SITE, wp } from './harness'

const S3: S3Config = { endpoint: 'http://localhost:9010', region: 'us-east-1', bucket: 'jagawp-test', accessKey: 'jagawplocal', secretKey: 'jagawplocalsecret' }

type Answer = { phase: string; need: Need[]; complete: { key: string; etags: string[] }[]; done: boolean; files: number; bytes: number; objects?: { key: string; size: number }[]; new_bytes?: number; db_bytes?: number; skipped_count?: number }

/** One whole backup, as the dashboard's jobs would run it. Returns the last answer and the number of steps. */
async function backup(key: CryptoKey, index: string | null) {
  const id = crypto.randomUUID()
  const uploads: Uploads = {}
  let urls: unknown[] = []
  let completed: string[] = []
  const indexUrl = index ? (await import('../../../src/features/sitebackup/s3')).presign(S3, { method: 'GET', key: index, expiresIn: 900 }) : null
  for (let step = 1; step <= 200; step++) {
    const result = await send(key, buildCommand(SITE, 'backup_step', { backup: id, index: await indexUrl, urls, completed }))
    if (result.status !== 200) return { id, step, answer: null, error: result.body }
    const answer = result.body as unknown as Answer
    completed = await completeUploads(S3, SITE, id, answer.complete, uploads)
    if (answer.done && !answer.complete.length) return { id, step, answer, error: null }
    urls = await presignNeeds(S3, SITE, id, answer.need, uploads)
  }
  return { id, step: 200, answer: null, error: 'too many steps' }
}

async function verify(id: string) {
  const start = await requiredObjects(S3, SITE, id)
  if ('error' in start) return { ok: false, error: start.error, used: 0 }
  let token: string | null = null
  let used = 0
  for (;;) {
    const page = await listSite(S3, SITE, start.required, token)
    used += page.used
    if (page.done) break
    token = page.token
  }
  return { ok: Object.keys(start.required).length === 0, missing: Object.keys(start.required), used, manifest: start.manifest }
}

async function emptyBucket() {
  const made = await s3Fetch(S3, { method: 'PUT', key: '' })
  if (![200, 409].includes(made.status)) throw new Error(`bucket: ${made.status}`)
  for (;;) {
    const xml = await (await s3Fetch(S3, { method: 'GET', key: '', query: { 'list-type': '2', prefix: siteFolder(SITE) } })).text()
    const keys = [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map(m => m[1]!)
    if (!keys.length) return
    await Promise.all(keys.map(key => s3Fetch(S3, { method: 'DELETE', key })))
  }
}

await run(async () => {
  await emptyBucket()
  const pair = await keyPair()
  const enrolled = await enrol(pair.publicKey)
  check('enrolled', enrolled.ok, enrolled)
  const backupKey = await wp('option', 'get', 'jagawp_backup_key').catch(() => '')
  // One file over 64 MB, uploaded in parts (multipart).
  await wp('eval', '$h = fopen(WP_CONTENT_DIR . "/uploads/jagawp-test-big.bin", "w"); for ($i = 0; $i < 70; $i++) fwrite($h, random_bytes(1048576)); fclose($h);')

  const first = await backup(pair.privateKey, null)
  check('a first backup ends done', !!first.answer?.done, first.error ?? first.answer)
  console.log(`  first backup: ${first.step} steps, ${first.answer?.files} files, ${Math.round((first.answer?.bytes ?? 0) / 1048576)} MB, new ${Math.round((first.answer?.new_bytes ?? 0) / 1048576)} MB, ${first.answer?.objects?.length} objects`)
  const checked = await verify(first.id)
  check('every object the first backup needs is in the bucket', checked.ok, checked)
  const manifest = checked.manifest!
  check('the manifest lists wp-content files and database parts', manifest.files.length === first.answer!.files && manifest.db.length > 0, { files: manifest.files.length, db: manifest.db.length })
  check('a file over 64 MB is uploaded in parts and listed', manifest.files.some(([path, size]) => path === 'uploads/jagawp-test-big.bin' && size === 70 * 1048576))
  check('the work folder and caches are left out', !manifest.files.some(([path]) => /^(jagawp-work-|cache\/|upgrade\/)/.test(path)))

  // The HMAC: made with the key only the site has (read here through wp-cli, as a test may).
  const key = backupKey || await wp('option', 'get', 'jagawp_backup_key')
  const text = gunzipSync(Buffer.from((await readObject(S3, `${backupFolder(SITE, first.id)}manifest.json.gz`))!)).toString()
  const [body, mac] = text.split('\n')
  check('the manifest is signed with the site\'s backup key', createHmac('sha256', key).update(body!).digest('hex') === mac)
  check('the backup key never leaves the site', !text.includes(key) && !JSON.stringify(first.answer).includes(key))
  check('parseManifest reads it', parseManifest(text)?.backup === first.id)

  // A database part holds the posts, one statement per line, without the connector's own options.
  const part = gunzipSync(Buffer.from((await readObject(S3, `${backupFolder(SITE, first.id)}${manifest.db[0]![0]}`))!)).toString()
  check('the dump starts with a table', /^DROP TABLE IF EXISTS `\w+`;\nCREATE TABLE/.test(part))
  const all = (await Promise.all(manifest.db.map(async ([name]) => gunzipSync(Buffer.from((await readObject(S3, `${backupFolder(SITE, first.id)}${name}`))!)).toString()))).join('')
  check('the dump leaves out jagawp options and transients', !/'jagawp_(?:connector|backup_key)'/.test(all) && !/'_transient_/.test(all))
  check('the dump has the posts table', all.includes(`INSERT INTO \`${manifest.prefix}posts\``))

  // A second backup of an unchanged site uploads only its own files (manifest, index, database parts).
  const index = `${backupFolder(SITE, first.id)}index.json.gz`
  const second = await backup(pair.privateKey, index)
  check('a second backup ends done', !!second.answer?.done, second.error)
  const shared = second.answer?.objects?.filter(o => !o.key.startsWith('@')) ?? []
  check('an unchanged site uploads no content again', shared.length === 0, shared.slice(0, 5))
  console.log(`  second backup: ${second.step} steps, ${second.answer?.objects?.length} objects`)
  check('the second backup verifies', (await verify(second.id)).ok)

  // A changed file is uploaded again; the index keeps both contents.
  await wp('eval', 'file_put_contents(WP_CONTENT_DIR . "/uploads/jagawp-test-changed.txt", "changed " . microtime());')
  const third = await backup(pair.privateKey, `${backupFolder(SITE, second.id)}index.json.gz`)
  const added = third.answer?.objects?.filter(o => !o.key.startsWith('@')) ?? []
  check('a changed small file goes into a new pack', added.length === 1 && added[0]!.key.startsWith('packs/'), added)
  const thirdIndex = parseIndex(gunzipSync(Buffer.from((await readObject(S3, `${backupFolder(SITE, third.id)}index.json.gz`))!)).toString())
  check('the new index holds the old contents too', !!thirdIndex && Object.keys(thirdIndex).length > manifest.files.length - 50)

  // TC-36: a missing object fails the check.
  const victim = Object.keys((await requiredObjects(S3, SITE, third.id) as { required: Record<string, number> }).required).find(k => k.includes('/packs/'))!
  await s3Fetch(S3, { method: 'DELETE', key: victim })
  const broken = await verify(third.id)
  check('TC-36: a backup with a missing object fails its check', !broken.ok && !!broken.missing?.includes(victim), broken.missing)

  // The connector refuses what is not a backup id, and a step of a finished backup answers the same.
  const bad = await send(pair.privateKey, buildCommand(SITE, 'backup_step', { backup: '../../etc' }))
  check('a bad backup id is refused', bad.status === 422 && bad.body?.code === 'bad_command', bad)
  const again = await send(pair.privateKey, buildCommand(SITE, 'backup_step', { backup: third.id, urls: [], completed: [] }))
  check('a finished backup answers done again', again.status === 200 && again.body?.done === true, again.body)
  await wp('eval', 'unlink(WP_CONTENT_DIR . "/uploads/jagawp-test-changed.txt"); unlink(WP_CONTENT_DIR . "/uploads/jagawp-test-big.bin");')
  // The other connector tests start from a site that is not connected.
  check('forget answers ok', (await send(pair.privateKey, buildCommand(SITE, 'forget'))).status === 200)
})
