// TC-29, TC-30, and TC-31 on the local WordPress (bun run wp:up): the connector's users, maintenance mode, and cleanup,
// driven by the dashboard's own protocol code, and read with the dashboard's own parsers (contract.ts): what the Worker would
// make of the real answers, which its tests (a fake site) cannot show. The site is a throwaway one: what these checks create,
// they remove again.
// Run: bun run connector:test (after e2e.ts). It leaves the local site disconnected.
import { parseCleanupResult, parseMaintenance, parseSnapshot, parseUserChange, parseWpUsers } from '../../../src/features/sites/contract'
import { buildCommand } from '../../../src/features/sites/protocol'
import { AJAX, check, enrol, keyPair, run, send, SITE, wp } from './harness'

const HOME = AJAX.replace(/wp-admin\/admin-ajax\.php.*$/, '')
const LOGIN = AJAX.replace('action=jagawp', 'action=jagawp_login')

type Answer = { status: number; body: Record<string, unknown> | null }
const failedWith = (result: Answer, code: string) => result.status === 422 && result.body?.code === code
const visit = (path: string, cookie = '') => fetch(HOME + path, { redirect: 'manual', headers: cookie ? { cookie } : {} })
/** Rows of a query on the site's database, read straight from MySQL (not through the connector). */
const db = async (query: string) => JSON.parse(await wp('eval', `global $wpdb; echo json_encode($wpdb->get_results(${JSON.stringify(query)}, ARRAY_N));`)) as (string | null)[][]
const one = async (query: string) => Number((await db(query))[0][0])

await run(async () => {
  const { publicKey, privateKey } = await keyPair()
  check('enrolment', (await enrol(publicKey)).ok)
  // An earlier test may have left WordPress's database behind its files, which sends every wp-admin page to the upgrade screen.
  await wp('core', 'update-db').catch(() => '')
  const command = (action: string, args: Record<string, unknown> = {}) => send(privateKey, buildCommand(SITE, action, args))
  // The sign-in clears the old cookies first and sets the new ones after, as a browser's cookie jar would end up with them.
  const adminCookie = async () => {
    const token = (await command('login', { user: 'admin' })).body?.token
    const jar = new Map<string, string>()
    for (const line of (await fetch(`${LOGIN}&token=${token}`, { redirect: 'manual' })).headers.getSetCookie()) {
      const pair = line.split(';')[0]
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1))
    }
    return [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
  }

  // TC-30: maintenance mode.
  await wp('option', 'delete', 'jagawp_maintenance').catch(() => '')
  const freshState = (await command('state')).body
  const fresh = freshState?.maintenance as { on: boolean; title: string; message: string } | undefined
  check('state says maintenance mode is off, with the default words', fresh?.on === false && fresh.title === 'Sedang dalam pemeliharaan' && fresh.message.startsWith('Situs sedang dalam pemeliharaan'), fresh)
  const snapshot = parseSnapshot(freshState)
  check('the dashboard reads that state: the administrators and the switch', !!snapshot && snapshot.admins?.includes('admin') === true && snapshot.maintenance.on === false, freshState)
  check('the site answers visitors', (await visit('')).status === 200)
  const maintenance = (args: Record<string, unknown>) => command('maintenance', { on: true, title: 'Kembali sebentar lagi', message: 'Kami sedang memperbarui situs.\nTerima kasih.', ...args })
  const on = await maintenance({})
  check('turning it on answers what was stored', on.status === 200 && on.body?.on === true && on.body.title === 'Kembali sebentar lagi', on)
  check('…and the dashboard reads that answer as the switch it sent', JSON.stringify(parseMaintenance(on.body)) === JSON.stringify({ on: true, title: 'Kembali sebentar lagi', message: 'Kami sedang memperbarui situs.\nTerima kasih.' }), on.body)
  const page = await visit('')
  const html = await page.text()
  check('a visitor gets 503 with the title and message', page.status === 503 && html.includes('<h1>Kembali sebentar lagi</h1>') && html.includes('Kami sedang memperbarui situs.<br />') && html.includes('Terima kasih.'), { status: page.status })
  check('…and search engines are told to come back and not to index it', page.headers.get('retry-after') === '3600' && page.headers.get('x-robots-tag')?.includes('noindex') === true
    && html.includes('name="robots"') && page.headers.get('cache-control')?.includes('no-cache') === true, [...page.headers])
  check('…and the uptime check can tell it is maintenance', page.headers.get('x-jagawp-maintenance') === '1' && page.headers.get('content-type')?.startsWith('text/html') === true)
  check('every page of the site is held back, the feed and robots.txt too', (await Promise.all(['sample-page/', '?s=x', 'feed/', 'robots.txt'].map(path => visit(path)))).every(response => response.status === 503))
  check('the login page, the REST API, and admin-ajax.php work as before', (await visit('wp-login.php')).status === 200 && (await visit('wp-json/')).status === 200
    && (await command('ping')).status === 200)
  const cookie = await adminCookie()
  const admin = await visit('', cookie)
  check('a signed-in administrator sees the site', cookie.includes('wordpress_logged_in_') && admin.status === 200 && !(await admin.text()).includes('Kembali sebentar lagi'), admin.status)
  check('a visitor with a cookie that is not a login still gets the page', (await visit('', 'wordpress_logged_in_x=1')).status === 503)
  const sneaky = await maintenance({ title: '<script>alert(1)</script>Judul <b>tebal</b>', message: '<img src=x onerror=alert(1)>Pesan' })
  const sneakyHtml = await (await visit('')).text()
  check('tags are removed from the title and message (a script with them), so the page shows only text', sneaky.body?.title === 'Judul tebal' && sneaky.body.message === 'Pesan'
    && !sneakyHtml.includes('<script>alert') && !sneakyHtml.includes('onerror') && sneakyHtml.includes('<h1>Judul tebal</h1>'), sneaky.body)
  const odd: unknown[] = []
  for (const args of [{ on: 'yes' }, { on: 1 }, { on: null }, { title: '' }, { title: '   ' }, { title: 'x'.repeat(101) }, { message: '' }, { message: 'x'.repeat(501) }, { title: 5 }, { message: ['a'] }, { title: undefined }]) {
    if (!failedWith(await maintenance(args), 'bad_command')) odd.push(args)
  }
  check('a switch that is not a yes or no, or words that are empty or too long, change nothing', odd.length === 0
    && JSON.stringify((await command('state')).body?.maintenance) === JSON.stringify({ on: true, title: 'Judul tebal', message: 'Pesan' }), odd)
  check('the longest title and message are accepted', (await maintenance({ title: 'x'.repeat(100), message: 'y'.repeat(500) })).status === 200)
  const off = await maintenance({ on: false, title: 'Judul tetap', message: 'Pesan tetap' })
  check('turning it off shows the site to visitors again', off.status === 200 && off.body?.on === false && (await visit('')).status === 200)
  check('…and keeps the title and message for the next time', JSON.stringify((await command('state')).body?.maintenance) === JSON.stringify({ on: false, title: 'Judul tetap', message: 'Pesan tetap' }))
  await maintenance({})
  check('the settings page offers to turn it off when the dashboard cannot', await (async () => {
    const settings = await (await visit('wp-admin/options-general.php?page=jagawp', cookie)).text()
    // The form's own nonce is the last one before its hidden field.
    const nonce = [...settings.slice(0, settings.indexOf('name="jagawp_maintenance_off"')).matchAll(/name="_wpnonce" value="([a-f0-9]+)"/g)].at(-1)?.[1]
    if (!settings.includes('Matikan mode pemeliharaan') || !nonce) return false
    const post = await fetch(`${HOME}wp-admin/options-general.php?page=jagawp`, { method: 'POST', redirect: 'manual', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _wpnonce: nonce, jagawp_maintenance_off: '1' }) })
    return (await post.text()).includes('Mode pemeliharaan dimatikan.') && (await visit('')).status === 200
  })())
  await maintenance({})
  check('forgetting the site turns maintenance mode off too', (await command('forget')).status === 200 && (await visit('')).status === 200 && (await wp('option', 'get', 'jagawp_maintenance').catch(() => 'none')) === 'none')

  // Everything below needs the connection again.
  const second = await keyPair()
  check('enrolment again', (await enrol(second.publicKey)).ok)
  const call = (action: string, args: Record<string, unknown> = {}) => send(second.privateKey, buildCommand(SITE, action, args))

  // TC-31: cleanup deletes exactly what it counted.
  const cleanup = (args: Record<string, unknown>) => call('cleanup', { op: 'count', revisions: 3, transients: true, spam: true, ...args })
  const counts = (answer: Answer) => [answer.body?.revisions, answer.body?.transients, answer.body?.spam]
  await wp('post', 'delete', ...(await wp('post', 'list', '--post_type=any', '--s=jagawp-care', '--field=ID', '--post_status=any').then(ids => ids.split('\n').filter(Boolean))), '--force').catch(() => '')
  const made = JSON.parse(await wp('eval', `
    $posts = [];
    foreach ([7, 4, 2] as $i => $edits) {
      $id = wp_insert_post(['post_title' => 'jagawp-care-' . $i, 'post_content' => 'v0', 'post_status' => 'publish']);
      for ($n = 1; $n <= $edits; $n++) { wp_update_post(['ID' => $id, 'post_content' => 'v' . $n]); }
      $posts[] = $id;
    }
    // Transients: three expired, one that is not yet, one that never expires, an expired site transient, and a timeout with no value.
    foreach (['a', 'b', 'c'] as $name) { set_transient('jagawp_care_' . $name, 'x', 3600); update_option('_transient_timeout_jagawp_care_' . $name, time() - 100); }
    set_transient('jagawp_care_later', 'x', 3600);
    set_transient('jagawp_care_never', 'x', 0);
    set_site_transient('jagawp_care_site', 'x', 3600); update_option('_site_transient_timeout_jagawp_care_site', time() - 100);
    add_option('_transient_timeout_jagawp_care_orphan', time() - 100, '', 'no');
    add_option('jagawp_care_bystander', 'keep me', '', 'no');
    // Comments: three spam (one with a custom field), one approved, one waiting, one in the trash.
    $post = $posts[0];
    $comments = [];
    foreach (['spam', 'spam', 'spam', '1', '0', 'trash'] as $i => $state) {
      $comments[] = wp_insert_comment(['comment_post_ID' => $post, 'comment_author' => 'jagawp-care', 'comment_content' => 'komentar ' . $i, 'comment_approved' => $state]);
    }
    add_comment_meta($comments[0], 'jagawp_care', 'x');
    echo json_encode(['posts' => $posts, 'comments' => $comments]);
  `)) as { posts: number[]; comments: number[] }
  const revisionsOf = async (post: number) => (await db(`SELECT ID FROM wp_posts WHERE post_type = 'revision' AND post_parent = ${post} ORDER BY ID DESC`)).map(row => Number(row[0]))
  const before = await Promise.all(made.posts.map(revisionsOf))
  check('the posts have revisions to clean', before.every(ids => ids.length >= 2) && before[0].length > 3, before.map(ids => ids.length))
  const total = () => one("SELECT COUNT(*) FROM wp_posts WHERE post_type = 'revision'")
  const options = () => one("SELECT COUNT(*) FROM wp_options WHERE option_name LIKE '%transient%'")
  const comments = () => one('SELECT COUNT(*) FROM wp_comments')
  const state = { revisions: await total(), options: await options(), comments: await comments() }

  const counted = await cleanup({ op: 'count' })
  const expectedRevisions = await one("SELECT COALESCE(SUM(n - 3), 0) FROM (SELECT COUNT(*) AS n FROM wp_posts WHERE post_type = 'revision' GROUP BY post_parent HAVING n > 3) t")
  check('a count answers the three kinds, and the revisions beyond the newest 3 of each post', counted.status === 200 && counted.body?.revisions === expectedRevisions
    && expectedRevisions >= before.reduce((sum, ids) => sum + Math.max(0, ids.length - 3), 0) && Number(counted.body?.transients) >= 5 && counted.body?.spam === 3 && counted.body?.complete === true, counted.body)
  check('…and the dashboard reads the count', parseCleanupResult(counted.body)?.revisions === expectedRevisions && parseCleanupResult(counted.body)?.complete === true, counted.body)
  check('counting deletes nothing', await total() === state.revisions && await options() === state.options && await comments() === state.comments)
  check('a count of every revision is the number of revisions (the newest 0 stay)', (await cleanup({ revisions: 0, transients: false, spam: false })).body?.revisions === state.revisions)
  check('…and a kind that is not asked for is 0', JSON.stringify(counts(await cleanup({ revisions: null, transients: false, spam: true }))) === '[0,0,3]'
    && JSON.stringify(counts(await cleanup({ revisions: 3, transients: false, spam: false }))) === JSON.stringify([expectedRevisions, 0, 0]))
  check('what is more than there is to keep counts 0', (await cleanup({ revisions: 1000, transients: false, spam: false })).body?.revisions === 0)

  const badRuns: unknown[] = []
  for (const args of [{ op: 'drop' }, { revisions: -1 }, { revisions: 1001 }, { revisions: 2.5 }, { revisions: '3' }, { transients: 'yes' }, { spam: 1 }, { revisions: null, transients: false, spam: false }]) {
    if (!failedWith(await cleanup({ op: 'run', ...args }), 'bad_command')) badRuns.push(args)
  }
  check('a run needs a real op and at least one kind, and numbers and booleans as they are', badRuns.length === 0 && await total() === state.revisions && await options() === state.options && await comments() === state.comments, badRuns)
  const stopped = JSON.parse(await wp('eval', 'echo json_encode([jagawp_delete_revisions(3, microtime(true) - 1), jagawp_delete_transients(microtime(true) - 1), jagawp_delete_spam(microtime(true) - 1)]);')) as [number, boolean][]
  check('a run out of time stops with nothing deleted, and says it is not complete', JSON.stringify(stopped) === '[[0,false],[0,false],[0,false]]' && await total() === state.revisions && await comments() === state.comments, stopped)

  const run = await cleanup({ op: 'run' })
  check('a run deletes exactly what the count showed (TC-31)', run.status === 200 && JSON.stringify(counts(run)) === JSON.stringify(counts(counted)) && run.body?.complete === true, { counted: counted.body, run: run.body })
  check('…and the dashboard reads the run as the same numbers', JSON.stringify(parseCleanupResult(run.body)) === JSON.stringify(parseCleanupResult(counted.body)) && parseCleanupResult(run.body) !== null, run.body)
  const after = await Promise.all(made.posts.map(revisionsOf))
  check('…revisions: the newest 3 of each post stay, the older ones are gone', after.every((ids, i) => JSON.stringify(ids) === JSON.stringify(before[i].slice(0, 3))), after)
  check('…and nothing but those revisions went: the posts stay, and the count of revisions fell by what was counted',
    await total() === state.revisions - expectedRevisions && await one(`SELECT COUNT(*) FROM wp_posts WHERE ID IN (${made.posts.join(',')}) AND post_type = 'post'`) === 3)
  const gone = JSON.parse(await wp('eval', `echo json_encode([
    get_option('_transient_jagawp_care_a'), get_option('_transient_timeout_jagawp_care_c'), get_option('_site_transient_jagawp_care_site'), get_option('_site_transient_timeout_jagawp_care_site'),
    get_option('_transient_timeout_jagawp_care_orphan'), get_transient('jagawp_care_later'), get_transient('jagawp_care_never'), get_option('jagawp_care_bystander')]);`)) as unknown[]
  check('…transients: the expired ones are gone with their timeouts, the others stay', JSON.stringify(gone) === JSON.stringify([false, false, false, false, false, 'x', 'x', 'keep me']), gone)
  check('…and the expired ones are not left behind (a count after is 0)', JSON.stringify(counts(await cleanup({ op: 'count' }))) === '[0,0,0]')
  const left = JSON.parse(await wp('eval', `echo json_encode(array_map(fn ($id) => get_comment($id)?->comment_approved, ${JSON.stringify(made.comments)}));`)) as (string | null)[]
  check('…spam comments: only the spam is gone, with its custom fields', JSON.stringify(left) === JSON.stringify([null, null, null, '1', '0', 'trash'])
    && await one(`SELECT COUNT(*) FROM wp_commentmeta WHERE comment_id = ${made.comments[0]}`) === 0, left)
  check('a second run finds nothing to do', JSON.stringify(counts(await cleanup({ op: 'run' }))) === '[0,0,0]')
  await wp('post', 'delete', ...made.posts.map(String), '--force')
  await wp('option', 'delete', 'jagawp_care_bystander')
  await wp('eval', "delete_transient('jagawp_care_later'); delete_transient('jagawp_care_never');")

  // TC-29: users.
  const users = (args: Record<string, unknown> = {}) => call('users', args)
  type Listed = { users: { id: number; login: string; name: string; email: string; roles: string[]; registered: string | null; posts: number }[]; total: number; roles: { key: string; name: string }[] }
  await wp('user', 'delete', 'jagawp-new', 'jagawp-second', '--yes').catch(() => '')
  const logins = await wp('user', 'list', '--field=user_login')
  const listed = (await users()).body as unknown as Listed
  const me = listed.users.find(user => user.login === 'admin')
  check('users lists a page by login with roles, the date joined, and the number of posts', !!me && me.roles.join() === 'administrator' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(me.registered ?? '')
    && typeof me.posts === 'number' && listed.total === listed.users.length, listed)
  check('…and the roles of the site', listed.roles.some(role => role.key === 'administrator') && listed.roles.some(role => role.key === 'editor'), listed.roles)
  const read = parseWpUsers(listed)
  check('…and the dashboard reads the page as it is', !!read && read.total === listed.total && read.users.length === listed.users.length && read.roles.length === listed.roles.length, listed)
  const added = await call('user_add', { login: 'jagawp-new', email: 'jagawp-new@example.org', role: 'editor' })
  check('a user is added with a role, and told whether the email went out', added.status === 200 && typeof added.body?.id === 'number' && added.body.login === 'jagawp-new'
    && typeof added.body.mailed === 'boolean' && JSON.stringify(added.body.admins) === '["admin"]', added)
  const addedRead = parseUserChange(added.body)
  check('…and the dashboard reads that answer: who, whether the email went, and the administrators', addedRead?.login === 'jagawp-new' && addedRead.id === added.body?.id && addedRead.mailed === added.body?.mailed
    && JSON.stringify(addedRead.admins) === '["admin"]', added.body)
  const newId = Number(added.body?.id)
  check('…it is an editor in WordPress, with a password nobody was told', await wp('user', 'get', 'jagawp-new', '--field=roles') === 'editor'
    && (await wp('user', 'get', 'jagawp-new', '--field=user_pass')).length > 20)
  const found = (await users({ search: 'jagawp-n' })).body as unknown as Listed
  const editors = (await users({ role: 'editor' })).body as unknown as Listed
  check('a search finds users by login, and a role narrows the list', found.users.length === 1 && found.users[0].login === 'jagawp-new' && found.total === 1
    && editors.users.some(user => user.login === 'jagawp-new') && editors.users.every(user => user.roles.includes('editor')), { found, editors })
  const first = (await users({ per_page: 1, page: 1 })).body as unknown as Listed
  const next = (await users({ per_page: 1, page: 2 })).body as unknown as Listed
  check('pages are cut as asked', first.users.length === 1 && next.users.length === 1 && first.users[0].id !== next.users[0].id && first.total >= 2 && first.total === next.total)
  const loose: unknown[] = []
  for (const args of [{ per_page: 0 }, { per_page: 101 }, { page: 0 }, { page: 1.5 }, { search: 'x'.repeat(61) }, { role: 5 }, { search: ['a'] }]) {
    if (!failedWith(await users(args), 'bad_command')) loose.push(args)
  }
  check('a page, a size, a search, or a role out of range is refused', loose.length === 0, loose)
  const add = (args: Record<string, unknown>) => call('user_add', { login: 'jagawp-second', email: 'jagawp-second@example.org', role: 'author', ...args })
  check('a login or an email that is taken, or not valid, is refused with its own code', failedWith(await add({ login: 'admin' }), 'user_exists') && failedWith(await add({ email: 'jagawp-new@example.org' }), 'email_exists')
    && failedWith(await add({ email: 'not-an-email' }), 'bad_email') && failedWith(await add({ login: 'bad login!' }), 'bad_login') && failedWith(await add({ login: '<b>x</b>' }), 'bad_login')
    && failedWith(await add({ role: 'no-such-role' }), 'bad_role') && failedWith(await add({ login: '' }), 'bad_command') && failedWith(await add({ login: 'x'.repeat(61) }), 'bad_command')
    && failedWith(await add({ email: 5 }), 'bad_command'))
  check('…and none of them made a user', await wp('user', 'list', '--field=user_login') === `${logins}\njagawp-new`)

  // The last administrator cannot be deleted or demoted, whatever is asked (TC-29).
  const adminId = me!.id
  const demote = await call('user_role', { id: adminId, role: 'editor' })
  check('the only administrator cannot be given another role', failedWith(demote, 'last_admin') && demote.body?.message === 'Minimal harus ada satu administrator.' && await wp('user', 'get', 'admin', '--field=roles') === 'administrator', demote)
  const remove = await call('user_delete', { id: adminId, reassign: newId })
  check('…nor deleted, with or without a user to take the posts', failedWith(remove, 'last_admin') && failedWith(await call('user_delete', { id: adminId, reassign: adminId }), 'bad_command')
    && (await wp('user', 'list', '--field=user_login')).includes('admin'), remove)
  check('a user who is not an administrator changes role freely', (await call('user_role', { id: newId, role: 'author' })).status === 200 && await wp('user', 'get', 'jagawp-new', '--field=roles') === 'author')
  const promoted = await call('user_role', { id: newId, role: 'administrator' })
  check('a second administrator is made, and the answer lists both', promoted.status === 200 && JSON.stringify(promoted.body?.admins) === '["admin","jagawp-new"]'
    && JSON.stringify(parseUserChange(promoted.body)?.admins) === '["admin","jagawp-new"]', promoted.body)
  check('with two administrators, either can be demoted', (await call('user_role', { id: newId, role: 'editor' })).status === 200 && (await call('user_role', { id: newId, role: 'administrator' })).status === 200
    && (await call('user_role', { id: adminId, role: 'editor' })).status === 200)
  const again = await call('user_role', { id: newId, role: 'subscriber' })
  check('…and then the one left is the last (TC-29)', failedWith(again, 'last_admin') && await wp('user', 'get', 'jagawp-new', '--field=roles') === 'administrator'
    && failedWith(await call('user_delete', { id: newId, reassign: adminId }), 'last_admin'), again)
  check('the first administrator can be made one again', (await call('user_role', { id: adminId, role: 'administrator' })).status === 200 && await wp('user', 'get', 'admin', '--field=roles') === 'administrator')

  const post = Number(await wp('post', 'create', '--post_title=jagawp-care-owned', '--post_status=publish', `--post_author=${newId}`, '--porcelain'))
  check('users counts the posts of each user', ((await users({ search: 'jagawp-new' })).body as unknown as Listed).users[0].posts === 1)
  const delet = (args: Record<string, unknown>) => call('user_delete', { id: newId, reassign: adminId, ...args })
  check('a user to delete, or to take the posts, must exist and be another user', failedWith(await delet({ id: 99999 }), 'no_user') && failedWith(await delet({ reassign: 99999 }), 'no_reassign')
    && failedWith(await delet({ reassign: newId }), 'bad_command') && failedWith(await delet({ reassign: undefined }), 'bad_command') && failedWith(await delet({ id: 'x' }), 'bad_command'))
  const deleted = await delet({})
  check('deleting a user moves their posts to the user asked for', deleted.status === 200 && deleted.body?.login === 'jagawp-new' && deleted.body.reassigned_to === 'admin'
    && JSON.stringify(deleted.body.admins) === '["admin"]' && await wp('post', 'get', String(post), '--field=post_author') === String(adminId)
    && !(await wp('user', 'list', '--field=user_login')).includes('jagawp-new'), deleted)
  const deletedRead = parseUserChange(deleted.body)
  check('…and the dashboard reads that answer: who was deleted, who took the posts, and the administrators left', deletedRead?.login === 'jagawp-new' && deletedRead.reassigned_to === 'admin'
    && JSON.stringify(deletedRead.admins) === '["admin"]', deleted.body)
  await wp('post', 'delete', String(post), '--force')
  check('the users made for the test are gone, and the site has its one administrator', await wp('user', 'list', '--field=user_login') === logins && JSON.stringify((await call('state')).body?.admins) === '["admin"]')

  await call('forget')
})
