// Restore (SPEC section 12, TC-37) on the local WordPress and the local S3 server (RustFS, wordpress/dev): a backup,
// changes, a restore, and a comparison of database and files with the state before the changes (tests/snapshot.php).
// Then the refusals (an unsigned backup, another site's address), "Izinkan pemulihan", and a restore from zero into a
// WordPress installed again under another table prefix. The site is put back as it was at the end.
//   bun wordpress/jagawp-connector/tests/restore.ts
import { buildCommand } from '../../../src/features/sites/protocol'
import { check, enrol, keyPair, run, send, SITE, wp } from './harness'
import { backup, emptyBucket, restore } from './s3-driver'

type Snapshot = { prefix: string; tables: Record<string, string>; options: Record<string, string>; files: string; count: number; sample: Record<string, string> }
const snapshot = async () => JSON.parse(await wp('eval-file', 'wp-content/plugins/jagawp-connector/tests/snapshot.php')) as Snapshot
const same = (a: Snapshot, b: Snapshot) => JSON.stringify(a.tables) === JSON.stringify(b.tables) && a.files === b.files
const differing = (a: Snapshot, b: Snapshot) => ({
  tables: Object.keys({ ...a.tables, ...b.tables }).filter(t => a.tables[t] !== b.tables[t]),
  options: Object.keys({ ...a.options, ...b.options }).filter(o => a.options[o] !== b.options[o]),
  files: a.files === b.files ? 0 : `${a.count} / ${b.count}`, sample: [a.sample, b.sample],
})
const DUMP = '/var/www/html/jagawp-restore-test.sql'
const DIR = 'WP_CONTENT_DIR . "/uploads/jagawp-restore"'
/** Waits out opcache after wp-config.php changes (it revalidates every 2 seconds). */
const settle = () => new Promise(resolve => setTimeout(resolve, 2500))

await run(async () => {
  await emptyBucket()
  const pair = await keyPair()
  check('enrolled', (await enrol(pair.publicKey)).ok)
  // What the backup holds: a post, an option, and files, one of which is deleted after the backup.
  await wp('eval', `wp_mkdir_p(${DIR}); file_put_contents(${DIR} . "/a.txt", "asli"); file_put_contents(${DIR} . "/hapus.txt", "akan dihapus");
    update_option("restoretest_marker", "asli"); wp_insert_post(["post_title" => "Pos asli", "post_name" => "jagawp-restore-asli", "post_status" => "publish"]);`)
  // The whole database is exported once, to put the site back after the restore from zero.
  await wp('db', 'export', DUMP)
  const before = await snapshot()
  check('the snapshot sees the test files', Object.keys(before.sample).length === 2, before.sample)

  const made = await backup(pair.privateKey, null)
  check('a backup ends done', !!made.answer?.done, made.error)

  // Changes after the backup: database rows changed, added, and the option; a file changed, one added, one deleted.
  await wp('eval', `file_put_contents(${DIR} . "/a.txt", "diubah"); unlink(${DIR} . "/hapus.txt"); file_put_contents(${DIR} . "/baru.txt", "baru");
    update_option("restoretest_marker", "diubah"); wp_insert_post(["post_title" => "Pos baru", "post_status" => "publish"]);
    $p = get_page_by_path("jagawp-restore-asli", OBJECT, "post"); wp_update_post(["ID" => $p->ID, "post_title" => "Pos diubah"]);`)
  const changed = await snapshot()
  check('the changes show in the snapshot', !same(before, changed))

  // Bad commands are refused before anything is written.
  const bad = await send(pair.privateKey, buildCommand(SITE, 'restore_step', { restore: crypto.randomUUID(), backup: made.id, scope: 'all' }))
  check('a bad scope is refused', bad.status === 422 && bad.body?.code === 'bad_command', bad)

  // TC-37: database and files come back as they were at the backup.
  const started = Date.now()
  const restored = await restore(pair.privateKey, made.id, 'both')
  check('TC-37: a restore of database and files ends done', !!restored.answer?.done, restored.error)
  console.log(`  restore: ${restored.step} steps, ${Math.round((Date.now() - started) / 1000)} s, ${restored.answer?.objects} objects, ${restored.answer?.tables} tables, ${restored.answer?.placed} files written, ${restored.answer?.deleted} deleted`)
  check('the backup was signed by this site', restored.answer?.signed === true)
  const after = await snapshot()
  check('TC-37: database and files equal the state at the backup', same(before, after), differing(before, after))
  check('only the changed files were written and the new one deleted', restored.answer?.placed === 2 && restored.answer?.deleted === 1, restored.answer)
  check('maintenance mode is off again', await wp('eval', 'echo file_exists(ABSPATH . ".maintenance") ? "on" : "off";') === 'off')
  check('the connection survived the restore', (await send(pair.privateKey, buildCommand(SITE, 'ping'))).status === 200)
  const again = await send(pair.privateKey, buildCommand(SITE, 'restore_step', { restore: restored.id, backup: made.id, scope: 'both' }))
  check('a finished restore answers done again', again.status === 200 && again.body?.done === true, again.body)

  // Database only: a changed file stays changed.
  await wp('eval', `file_put_contents(${DIR} . "/a.txt", "diubah lagi"); update_option("restoretest_marker", "diubah lagi");`)
  const dbOnly = await restore(pair.privateKey, made.id, 'db')
  check('a database-only restore ends done', !!dbOnly.answer?.done, dbOnly.error)
  check('it brings the option back and leaves the files', await wp('eval', `echo get_option("restoretest_marker") . "|" . file_get_contents(${DIR} . "/a.txt");`) === 'asli|diubah lagi')
  await wp('eval', `file_put_contents(${DIR} . "/a.txt", "asli"); touch(${DIR} . "/a.txt", ${before.sample['uploads/jagawp-restore/a.txt']!.split(' ')[1]});`)

  // Without the key that signed it, the site refuses the backup unless "Izinkan pemulihan" is on.
  const key = await wp('option', 'get', 'jagawp_backup_key')
  await wp('option', 'delete', 'jagawp_backup_key')
  const unsigned = await restore(pair.privateKey, made.id, 'both')
  check('an unsigned backup is refused', unsigned.error !== null && (unsigned.error as Record<string, unknown>).code === 'restore_not_allowed', unsigned.error)
  await wp('option', 'update', 'jagawp_backup_key', key)

  // From zero: WordPress installed again under another table prefix, the connector connected again, the switch on.
  await wp('db', 'reset', '--yes')
  await wp('config', 'set', 'table_prefix', 'jg_')
  await settle()
  await wp('core', 'install', '--url=http://localhost:8091', '--title=Kosong', '--admin_user=admin', '--admin_password=admin', '--admin_email=admin@example.test', '--skip-email')
  await wp('plugin', 'activate', 'jagawp-connector')
  await wp('eval', `foreach (glob(${DIR} . "/*") as $f) unlink($f);`)
  const fresh = await keyPair()
  check('connected again after the reinstall', (await enrol(fresh.publicKey)).ok)
  const refused = await restore(fresh.privateKey, made.id, 'both')
  check('from zero: refused until a WordPress administrator allows it', (refused.error as Record<string, unknown> | null)?.code === 'restore_not_allowed', refused.error)
  await wp('eval', 'jagawp_restore_allow(true);')
  const fromZero = await restore(fresh.privateKey, made.id, 'both')
  check('from zero: the restore ends done', !!fromZero.answer?.done, fromZero.error)
  check('from zero: the backup was not signed by this site', fromZero.answer?.signed === false)
  const zero = await snapshot()
  check('from zero: the site is back under its new prefix', zero.prefix === 'jg_' && same(before, zero), differing(before, zero))
  check('from zero: the switch is off after the restore', await wp('eval', 'echo jagawp_restore_allowed_until();') === '0')
  check('from zero: the new connection survived', (await send(fresh.privateKey, buildCommand(SITE, 'ping'))).status === 200)
  check('from zero: an administrator can still sign in', (await wp('user', 'get', 'admin', '--field=roles')).includes('administrator'))

  // Put the site back as before the test, under its own prefix, without the work folder the new install made.
  const freshWork = await wp('option', 'get', 'jagawp_backup_work')
  await send(fresh.privateKey, buildCommand(SITE, 'forget'))
  await wp('db', 'reset', '--yes')
  await wp('config', 'set', 'table_prefix', 'wp_')
  await settle()
  await wp('db', 'import', DUMP)
  await wp('eval', `foreach (glob(${DIR} . "/*") as $f) unlink($f); rmdir(${DIR}); unlink("${DUMP}"); delete_option("restoretest_marker");
    if (get_option("jagawp_backup_work") !== "${freshWork}") jagawp_backup_remove(WP_CONTENT_DIR . "/${freshWork}");
    global $wpdb; foreach ($wpdb->get_col("SELECT ID FROM $wpdb->posts WHERE post_title IN ('Pos asli', 'Pos baru', 'Pos diubah')") as $id) wp_delete_post($id, true);`)
  // The dump was made while connected with the first key; the other connector tests start from a site that is not.
  await send(pair.privateKey, buildCommand(SITE, 'forget'))
  check('the site is not connected at the end', (await wp('option', 'get', 'jagawp_connector').catch(() => '')) === '')
})
