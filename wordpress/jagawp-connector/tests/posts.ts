// TC-41 and TC-43 to TC-56 on the local WordPress (bun run wp:up): the connector's posts and pages, driven by the dashboard's own
// protocol code and read with its own parsers (siteposts/contract.ts). A must-use plugin written here turns WordPress's constants
// and permissions as a test needs them and records the hooks that ran. What these checks create or set, they put back.
// Run: bun run connector:test. It leaves the local site disconnected.
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parsePost, parsePostAnswers, parsePostCategories, parsePostList, type Post, type PostList, type PostOp } from '../../../src/features/siteposts/contract'
import { buildCommand } from '../../../src/features/sites/protocol'
import { AJAX, check, enrol, keyPair, run, send, SITE } from './harness'

const HOME = AJAX.replace(/wp-admin\/admin-ajax\.php.*$/, '')
const LOGIN = AJAX.replace('action=jagawp', 'action=jagawp_login')
type Answer = { status: number; body: Record<string, unknown> | null }
const failedWith = (result: Answer, code: string) => result.status === 422 && result.body?.code === code
const COMPOSE = fileURLToPath(new URL('../../dev/compose.yaml', import.meta.url))
/** Runs PHP inside the running WordPress container and answers the JSON it prints: many times faster than a wp-cli container each time. */
const php = <T>(code: string) => new Promise<T>((resolve, reject) => {
  const child = execFile('docker', ['compose', '-f', COMPOSE, 'exec', '-T', '-u', '33:33', 'wordpress', 'php'], (error, stdout, stderr) => {
    try { if (error) throw error; resolve(JSON.parse(stdout.trim() || 'null') as T) } catch { reject(new Error(`php: ${stdout.slice(0, 300)} ${stderr.slice(0, 300)}`)) }
  })
  child.stdin!.end(`<?php require '/var/www/html/wp-load.php'; global $wpdb; ${code}`)
})

/** What the must-use plugin reads: constants, capabilities to take away, seconds a save takes. */
type Switches = { define?: Record<string, unknown>; deny?: string[]; slow?: number; limit?: number }
const MU = `<?php
$t = json_decode((string) get_option('jagawp_posts_test'), true) ?: [];
foreach ($t['define'] ?? [] as $k => $v) { if (!defined($k)) { define($k, $v); } }
if (isset($t['limit'])) { ini_set('max_execution_time', (string) $t['limit']); }
add_filter('user_has_cap', static fn ($caps) => array_diff_key($caps, array_flip($t['deny'] ?? [])));
$log = static function (string $what, int $id): void { $seen = (array) get_option('jagawp_posts_log', []); $seen[] = $what . ':' . $id . ':' . get_current_user_id(); update_option('jagawp_posts_log', $seen, false); };
add_action('save_post', static function (int $id) use ($t, $log): void { if (get_post_type($id) !== 'revision') { $log('save', $id); if (isset($t['slow'])) { sleep($t['slow']); } } });
add_action('clean_post_cache', static function (int $id) use ($log): void { if (get_post_type($id) !== 'revision') { $log('clean', $id); } });
add_action('transition_post_status', static function ($new, $old, $post) use ($log): void { if ($new !== $old) { $log($old . '>' . $new, $post->ID); } }, 10, 3);
`
const CLEAN = `
  foreach ($wpdb->get_col("SELECT ID FROM $wpdb->posts WHERE post_title LIKE 'jagawp-posts%' AND post_type IN ('post', 'page')") as $id) { wp_delete_post((int) $id, true); }
  foreach (get_terms(['taxonomy' => ['category', 'post_tag'], 'hide_empty' => false, 'name__like' => 'jagawp-posts']) as $term) { wp_delete_term($term->term_id, $term->taxonomy); }
  if ($u = get_user_by('login', 'jagawp-posts-other')) { require_once ABSPATH . 'wp-admin/includes/user.php'; wp_delete_user($u->ID); }
  @unlink(WPMU_PLUGIN_DIR . '/jagawp-posts-test.php'); delete_option('jagawp_posts_test'); delete_option('jagawp_posts_log');`
const CONTENT = `<!-- wp:paragraph --><p>Halo & "dunia" \\\\ 'x' 🙂</p><!-- /wp:paragraph --><!-- wp:html --><iframe src="https://example.org/e?a=1&b=2" onload="x()"></iframe><script>var a = '<b>';</script><!-- /wp:html -->`

await run(async () => {
  const { publicKey, privateKey } = await keyPair()
  check('enrolment', (await enrol(publicKey)).ok)
  const command = (action: string, args: Record<string, unknown> = {}) => send(privateKey, buildCommand(SITE, action, { user: 'admin', ...args }))
  await php(CLEAN)
  const options = await php<Record<string, unknown>>(`$o = []; foreach (['timezone_string', 'gmt_offset', 'show_on_front', 'page_on_front', 'page_for_posts', 'wp_page_for_privacy_policy', 'sticky_posts'] as $k) { $o[$k] = get_option($k); } echo json_encode($o);`)
  const setOptions = (values: Record<string, unknown>) => php(`foreach (json_decode(base64_decode('${Buffer.from(JSON.stringify(values)).toString('base64')}'), true) as $k => $v) { update_option($k, $v); }`)
  const switches = (values: Switches) => setOptions({ jagawp_posts_test: JSON.stringify(values), jagawp_posts_log: [] })
  const hooks = () => php<string[]>(`echo json_encode(array_values((array) get_option('jagawp_posts_log')));`)

  try {
    // Content goes in through $wpdb, so it is exactly this, whoever may write what.
    const made = await php<{ ids: Record<string, number>; cats: number[]; admin: number; other: number }>(`
      $content = base64_decode('${Buffer.from(CONTENT).toString('base64')}');
      wp_mkdir_p(WPMU_PLUGIN_DIR); file_put_contents(WPMU_PLUGIN_DIR . '/jagawp-posts-test.php', base64_decode('${Buffer.from(MU).toString('base64')}'));
      update_option('timezone_string', 'Asia/Jakarta');
      $other = wp_insert_user(['user_login' => 'jagawp-posts-other', 'user_pass' => wp_generate_password(24), 'user_email' => 'other@example.test', 'display_name' => 'Budi Penulis', 'role' => 'editor']);
      $cats = []; foreach (['A', 'B & C'] as $n) { $cats[] = wp_insert_term('jagawp-posts ' . $n, 'category')['term_id']; }
      $cats[] = wp_insert_term('jagawp-posts anak', 'category', ['parent' => $cats[0]])['term_id'];
      $ids = [];
      $rows = ['plain' => [], 'sticky' => ['post_date' => '2020-05-05 08:00:00'], 'locked' => [], 'secret' => ['post_password' => 'rahasia-sekali'], 'draft' => ['post_status' => 'draft'], 'draft2' => ['post_status' => 'draft'],
        'pending' => ['post_status' => 'pending'], 'private' => ['post_status' => 'private'], 'trashed' => [], 'late' => ['post_status' => 'draft'],
        'page' => ['post_type' => 'page'], 'front' => ['post_type' => 'page'], 'posts' => ['post_type' => 'page'], 'privacy' => ['post_type' => 'page'],
        'bulk1' => [], 'bulk2' => [], 'bulk3' => [], 'bulk4' => []];
      foreach ($rows as $key => $row) {
        $ids[$key] = wp_insert_post($row + ['post_title' => 'jagawp-posts ' . $key, 'post_content' => 'x', 'post_status' => 'publish', 'post_type' => 'post', 'post_author' => $other, 'comment_status' => 'closed', 'post_excerpt' => 'e'], true);
        if (($row['post_type'] ?? 'post') === 'post') { wp_set_post_categories($ids[$key], [$cats[0]]); wp_set_post_tags($ids[$key], ['jagawp-posts tag']); }
        update_post_meta($ids[$key], '_wp_page_template', 'elementor_canvas');
        $wpdb->update($wpdb->posts, ['post_content' => $content, 'post_excerpt' => '<em>kutipan</em><script>1</script>', 'post_content_filtered' => '<iframe></iframe>'], ['ID' => $ids[$key]]);
        clean_post_cache($ids[$key]);
      }
      stick_post($ids['sticky']); wp_trash_post($ids['trashed']);
      $wpdb->update($wpdb->posts, ['post_status' => 'future', 'post_date' => '2026-01-01 07:00:00', 'post_date_gmt' => '2026-01-01 00:00:00'], ['ID' => $ids['late']]);
      update_post_meta($ids['locked'], '_edit_lock', time() . ':' . $other);
      echo json_encode(['ids' => $ids, 'cats' => $cats, 'admin' => get_user_by('login', 'admin')->ID, 'other' => $other]);`)
    const { ids, cats } = made
    const list = async (args: Record<string, unknown> = {}) => {
      const answer = await command('posts', args)
      return { answer, list: parsePostList(answer.body) as PostList }
    }
    const find = async (key: string, args: Record<string, unknown> = {}) => (await list({ search: 'jagawp-posts', ...args })).list.posts.find(post => post.id === ids[key])!
    /** Everything a change must leave alone, straight from the database. */
    const kept = (key: string) => php<string>(`$p = $wpdb->get_row("SELECT * FROM $wpdb->posts WHERE ID = ${ids[key]}"); echo json_encode(md5($p->post_content . '|' . $p->post_excerpt . '|' . $p->post_content_filtered) . $p->comment_status . $p->post_author . get_post_meta($p->ID, '_wp_page_template', true));`)
    /** Sends one change with the row's fingerprint, as the page does; reads the answer as the dashboard does. */
    const change = async (rows: Post[], op: PostOp, args: Record<string, unknown> = {}) => {
      const answer = await command('post_change', { op, items: rows.map(row => ({ id: row.id, rev: row.rev })), ...args })
      const read = answer.status === 200 ? parsePostAnswers(answer.body, rows.map(row => ({ id: row.id, rev: row.rev, title: '' })), op) : null
      return { answer, results: read?.map(entry => entry.result) ?? [], codes: ((answer.body?.results ?? []) as { ok: boolean; code?: string }[]).map(entry => entry.ok ? 'ok' : entry.code) }
    }
    const post = (result: { results: { ok: boolean }[] }) => (result.results[0] as { post?: Post })?.post

    // TC-41: the list.
    await switches({})
    const all = await list({ search: 'jagawp-posts' })
    const rows = all.list.posts
    const titles = (posts: Post[]) => posts.map(row => row.title.replace('jagawp-posts ', '')).sort().join(' ')
    check('TC-41: the title search lists posts and pages, without the trash', titles(rows) === 'bulk1 bulk2 bulk3 bulk4 draft draft2 front late locked page pending plain posts privacy private secret sticky', titles(rows))
    check('…newest first, the sticky post once and at its date', rows.filter(row => row.id === ids.sticky).length === 1 && rows.at(-1)!.id === ids.sticky && rows.at(-1)!.sticky, rows.map(row => row.date))
    check('…and no content and no password in the answer', !/iframe|kutipan|rahasia-sekali/.test(JSON.stringify(all.answer.body)) && rows.find(row => row.id === ids.secret)!.password)
    const [trash, pages, inCategory, inChild, tagged] = [await list({ status: 'trash', search: 'jagawp-posts' }), await list({ type: 'page', search: 'jagawp-posts' }), await list({ category: cats[0], type: 'post' }), await list({ category: cats[1] }), rows.find(row => row.id === ids.plain)!]
    check('the filters for the trash, pages, and a category', titles(trash.list.posts) === 'trashed' && titles(pages.list.posts) === 'front page posts privacy' && inCategory.list.posts.length === 13 && inChild.list.posts.length === 0,
      [titles(trash.list.posts), titles(pages.list.posts), inCategory.list.posts.length])
    check('a row has its author, category, tag, and link', tagged.author === 'Budi Penulis' && tagged.categories[0].name === 'jagawp-posts A' && tagged.tags[0] === 'jagawp-posts tag' && tagged.link === `${HOME}jagawp-posts-plain/`, tagged)
    check('the search looks in titles only', (await list({ search: 'example.org/e' })).list.posts.length === 0)
    check('the site’s clock and trash', all.list.timezone === 'Asia/Jakarta' && all.list.trash_days === 30 && all.list.counts.post.trash >= 1, all.list)
    const odd = []
    for (const args of [{ type: 'product' }, { status: 'any' }, { page: 0 }, { page: 1001 }, { category: -1 }, { search: 'x'.repeat(101) }]) if (!failedWith(await command('posts', args), 'bad_command')) odd.push(args)
    check('filters outside the list are refused', odd.length === 0, odd)
    const terms = parsePostCategories((await command('post_terms', { search: 'jagawp-posts' })).body)
    check('categories are found by name, with their parent', terms?.length === 3 && terms.some(term => term.name === 'jagawp-posts B & C') && terms.some(term => term.parent === 'jagawp-posts A'), terms)

    // TC-43: a large site. The fixture's 20,000 posts (wordpress/dev/measure/fixture.sh), when this WordPress has them.
    const large = await php<number>(`echo (int) $wpdb->get_var("SELECT count(*) FROM $wpdb->posts WHERE post_name LIKE 'jagawp-fixture-%'");`) >= 20_000
    if (large) {
      const times: number[] = []
      let right = true
      for (const [args, next] of [[{}, true], [{ page: 1000 }, true], [{ search: 'Fixture 1999' }, false]] as const) {
        const started = performance.now()
        const page = await list(args)
        times.push(Math.round(performance.now() - started))
        right &&= page.list.next === next && page.list.posts.length > 0
      }
      check(`TC-43: 20,000 posts, each page within 2 seconds (${times.join(', ')} ms)`, right && times.every(ms => ms < 2000), times)
    } else console.log('SKIP TC-43: this WordPress has no 20,000 posts (wordpress/dev/measure/fixture.sh)')

    // TC-44, TC-45, TC-47, TC-53, TC-56: one post, changed as the login user.
    const before = await kept('plain')
    const edited = await change([await find('plain')], 'edit', { title: 'jagawp-posts <b>A</b> & B &amp; "C"', slug: 'Slug Baru', categories: [cats[1], cats[2]] })
    check('TC-53: a change answers the post’s new row', edited.codes[0] === 'ok' && post(edited)?.title === 'jagawp-posts <b>A</b> & B &amp; "C"' && post(edited)?.slug === 'slug-baru', edited.answer)
    const about = await php<{ last: string; revision: string; raw: string }>(`$p = get_post(${ids.plain}); $r = array_values(wp_get_post_revisions($p->ID)); echo json_encode(['last' => get_post_meta($p->ID, '_edit_last', true), 'revision' => $r ? $r[0]->post_author : null, 'raw' => $p->post_title]);`)
    check('TC-44: the login user is the last editor and the author of the revision; the post’s author stays', Number(about.last) === made.admin && Number(about.revision) === made.admin && post(edited)?.author === 'Budi Penulis', about)
    check('…tags in a title are stored as text', about.raw === 'jagawp-posts &lt;b&gt;A&lt;/b&gt; & B &amp;amp; "C"', about.raw)
    const ran = await hooks()
    check('…WordPress’s save hooks ran, as that user', ran.includes(`save:${ids.plain}:${made.admin}`), ran)
    check('TC-56: the hook that cache plugins clear a post by ran', ran.includes(`clean:${ids.plain}:${made.admin}`), ran)
    check('TC-45: the content, excerpt, template, and comment setting are byte for byte the same', await kept('plain') === before)
    const old = await fetch(`${HOME}jagawp-posts-plain/`, { redirect: 'manual' })
    check('TC-47: a published post’s old address redirects to the new one', old.status === 301 && old.headers.get('location') === `${HOME}slug-baru/`, [old.status, old.headers.get('location')])
    const taken = await change([await find('secret')], 'edit', { slug: 'slug-baru' })
    check('…a taken slug gets WordPress’s number, and the answer says so', post(taken)?.slug === 'slug-baru-2' && (taken.results[0] as { slug_taken: boolean }).slug_taken, taken.answer)
    check('TC-49: categories change and tags stay', post(edited)!.categories.map(term => term.id).sort().join() === [cats[1], cats[2]].sort().join() && post(edited)!.tags.join() === 'jagawp-posts tag', post(edited))
    const plain = await find('plain', { search: 'jagawp-posts' })
    check('…an empty choice and a category that is gone are refused', failedWith(await command('post_change', { op: 'edit', items: [{ id: plain.id, rev: plain.rev }], categories: [] }), 'bad_command')
      && failedWith((await change([plain], 'edit', { categories: [99999999] })).answer, 'no_category'))
    check('…a page has none', (await change([await find('page')], 'edit', { categories: [cats[0]] })).codes[0] === 'no_categories')

    // TC-45 again, where the login user may not write unfiltered HTML, for every action.
    await switches({ define: { DISALLOW_UNFILTERED_HTML: true } })
    const filtered: string[] = []
    for (const [key, steps] of [['draft', [['edit', { title: 'jagawp-posts draft' + ' 2' }], ['schedule', { at: '2030-01-01T08:00' }], ['edit', { status: 'publish' }], ['add_category', { category: cats[1] }], ['trash', {}], ['restore', {}]]],
      ['page', [['edit', { slug: 'jagawp-halaman' }], ['edit', { status: 'draft' }], ['edit', { status: 'publish' }], ['trash', {}], ['restore', {}]]]] as [string, [PostOp, Record<string, unknown>][]][]) {
      const was = await kept(key)
      for (const [op, args] of steps) {
        const row = await find(key, op === 'restore' ? { status: 'trash' } : {})
        const result = await change([row], op, args)
        if (result.codes[0] !== 'ok' || await kept(key) !== was) filtered.push(`${key} ${op} ${JSON.stringify(args)} ${result.codes[0]}`)
      }
    }
    check('TC-45: the same after every action, for a user who may not write unfiltered HTML', filtered.length === 0, filtered)
    const revision = await php<number>(`$bad = 0; foreach (wp_get_post_revisions(${ids.draft}) as $r) { $bad += str_contains($r->post_content, '<iframe') ? 0 : 1; } echo json_encode($bad);`)
    check('…and the revisions made on the way hold the whole content', revision === 0, revision)

    // TC-44: permissions.
    await switches({ deny: ['publish_posts'] })
    check('TC-44: a permission the user lacks is refused', (await change([await find('pending')], 'edit', { status: 'publish' })).codes[0] === 'no_permission' && (await find('pending')).status === 'pending')
    await switches({ deny: ['delete_others_posts', 'delete_published_posts'] })
    check('…also for the trash', (await change([await find('bulk1')], 'trash')).codes[0] === 'no_permission')
    await switches({})
    check('…and a user who is no administrator, or does not exist', failedWith(await command('posts', { user: 'jagawp-posts-other' }), 'not_admin') && failedWith(await command('post_change', { user: 'nobody', op: 'trash', items: [{ id: plain.id, rev: plain.rev }] }), 'not_admin'))

    // TC-46: the lock and the fingerprint.
    const locked = await find('locked')
    const refusedLock = await change([locked], 'edit', { title: 'jagawp-posts x' })
    check('TC-46: a post open in the editor is marked and refused, with who has it', locked.editing === 'Budi Penulis' && refusedLock.codes[0] === 'locked' && JSON.stringify(refusedLock.results[0]).includes('Sedang diedit oleh Budi Penulis'), refusedLock.answer)
    await php(`update_post_meta(${ids.locked}, '_edit_lock', time() . ':${made.admin}');`)
    check('…also when the login user has it open', (await change([await find('locked')], 'trash')).codes[0] === 'locked' && (await find('locked')).status === 'publish')
    await php(`update_post_meta(${ids.locked}, '_edit_lock', (time() - 200) . ':${made.admin}');`)
    const free = await find('locked')
    check('…an old lock does not count', free.editing === null && (await change([free], 'edit', { title: 'jagawp-posts locked' + ' 1' })).codes[0] === 'ok')
    check('…the same change sent again with the old fingerprint is refused', (await change([free], 'edit', { title: 'jagawp-posts locked' + ' 1' })).codes[0] === 'changed')
    const stale = await find('locked')
    await php(`$wpdb->update($wpdb->posts, ['post_content' => 'diubah'], ['ID' => ${ids.locked}]); clean_post_cache(${ids.locked});`)
    check('…a changed content alone counts as changed', (await change([stale], 'trash')).codes[0] === 'changed')

    // TC-48: scheduling on the site's clock.
    const draft = await find('draft2')
    const scheduled = await change([draft], 'schedule', { at: '2030-06-01T08:30' })
    const gmt = () => php<string>(`echo json_encode($wpdb->get_var("SELECT post_date_gmt FROM $wpdb->posts WHERE ID = ${ids.draft2}"));`)
    check('TC-48: a time is read in the site’s named zone', post(scheduled)?.status === 'future' && post(scheduled)?.date === '2030-06-01T08:30:00' && await gmt() === '2030-06-01 01:30:00', post(scheduled))
    check('…WordPress has its task to publish it', await php<number>(`echo json_encode(wp_next_scheduled('publish_future_post', [${ids.draft2}]));`) === Date.UTC(2030, 5, 1, 1, 30) / 1000)
    await setOptions({ timezone_string: '', gmt_offset: 5.5 })
    const offset = await change([await find('draft2')], 'schedule', { at: '2030-06-01T08:30' })
    check('…and in an offset', (await list()).list.timezone === '+05:30' && post(offset)?.status === 'future' && await gmt() === '2030-06-01 03:00:00', post(offset))
    await setOptions({ timezone_string: 'America/New_York', gmt_offset: '' })
    const row = await find('draft2')
    const wall = (ms: number) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York', dateStyle: 'short', timeStyle: 'short' }).format(ms).replace(' ', 'T')
    check('…a passed time, now, an hour the clock skips, and a day that does not exist are refused', failedWith((await change([row], 'schedule', { at: '2020-01-01T08:00' })).answer, 'past_time')
      && failedWith((await change([row], 'schedule', { at: wall(Date.now()) })).answer, 'past_time') && failedWith((await change([row], 'schedule', { at: '2030-03-10T02:30' })).answer, 'bad_time')
      && failedWith((await change([row], 'schedule', { at: '2030-02-30T08:00' })).answer, 'bad_time') && (await find('draft2')).status === 'future')
    check('…a published post cannot be scheduled', (await change([await find('bulk1')], 'schedule', { at: '2030-06-01T08:30' })).codes[0] === 'no_schedule')
    await setOptions({ timezone_string: 'Asia/Jakarta', gmt_offset: '' })
    const now = await change([await find('draft2')], 'edit', { status: 'publish' })
    check('…"Terbit" for a time still to come is visible now', post(now)?.status === 'publish' && Math.abs(Date.parse(`${post(now)!.date}+07:00`) - Date.now()) < 60_000, post(now))
    const late = await find('late')
    const published = await change([late], 'edit', { status: 'publish' })
    check('…a late post is marked, and publishing it keeps its time', late.late && post(published)?.status === 'publish' && post(published)?.date === '2026-01-01T07:00:00' && !post(published)?.late, [late, post(published)])

    // TC-50: password, sticky, private, special pages.
    const secret = await change([await find('secret')], 'edit', { title: 'jagawp-posts secret 2', status: 'draft' })
    const back = await change([post(secret)!], 'edit', { status: 'publish' })
    check('TC-50: a password survives title, slug, and status changes', post(secret)?.password === true && post(back)?.password === true && await php<string>(`echo json_encode(get_post(${ids.secret})->post_password);`) === 'rahasia-sekali')
    check('…private removes it, as WordPress does', post(await change([post(back)!], 'edit', { status: 'private' }))?.password === false)
    const sticky = await change([await find('sticky')], 'edit', { title: 'jagawp-posts sticky 2', slug: 'jagawp-tetap' })
    check('…the sticky mark stays', post(sticky)?.sticky === true)
    await setOptions({ show_on_front: 'page', page_on_front: ids.front, page_for_posts: ids.posts, wp_page_for_privacy_policy: ids.privacy })
    const special = []
    for (const key of ['front', 'posts', 'privacy']) {
      const page = await find(key)
      special.push(page.special === key, (await change([page], 'trash')).codes[0] === `special_${key}`, (await change([page], 'edit', { status: 'draft' })).codes[0] === `special_${key}`,
        (await change([page], 'edit', { title: `jagawp-posts ${key}` })).codes[0] === 'ok')
    }
    check('…the front, posts, and privacy pages can be renamed but neither trashed nor hidden', special.every(Boolean), special)
    await setOptions({ show_on_front: options.show_on_front, page_on_front: options.page_on_front, page_for_posts: options.page_for_posts, wp_page_for_privacy_policy: options.wp_page_for_privacy_policy })

    // TC-51: the trash.
    const comment = await php<number>(`echo json_encode(wp_insert_comment(['comment_post_ID' => ${ids.bulk1}, 'comment_content' => 'jagawp', 'comment_approved' => 1]));`)
    const live = await find('bulk1')
    check('TC-51: Hapus permanen refuses a post outside the trash', (await change([live], 'delete')).codes[0] === 'not_trash')
    await switches({ define: { EMPTY_TRASH_DAYS: 0 } })
    check('…without a trash nothing is deleted', (await list()).list.trash_days === 0 && (await change([live], 'trash')).codes[0] === 'no_trash' && (await find('bulk1')).status === 'publish')
    await switches({})
    const binned = await change([live], 'trash')
    check('…a trashed post cannot be edited', post(binned)?.status === 'trash' && (await change([post(binned)!], 'edit', { title: 'x' })).codes[0] === 'in_trash')
    const restored = await change([post(binned)!], 'restore')
    check('…it comes back as a draft with its slug and comments', post(restored)?.status === 'draft' && post(restored)?.slug === 'jagawp-posts-bulk1' && await php<string>(`echo json_encode(get_comment(${comment})->comment_approved);`) === '1', post(restored))
    const gone = await change([(await list({ status: 'trash', search: 'jagawp-posts trashed' })).list.posts[0]], 'delete')
    check('…and Hapus permanen deletes one from it', gone.results[0]?.ok === true && post(gone) === null && await php<number>(`echo json_encode((int) $wpdb->get_var("SELECT count(*) FROM $wpdb->posts WHERE ID = ${ids.trashed}"));`) === 0, gone.answer)

    // TC-52: several at once.
    const several = [await find('bulk1'), { ...await find('bulk2'), rev: '0'.repeat(32) }, await find('bulk3'), { ...await find('bulk4'), id: 999_999_999 }]
    const mixed = await change(several, 'edit', { status: 'publish' })
    check('TC-52: a refused post does not stop the others', mixed.codes.join() === 'ok,changed,ok,no_post', mixed.answer)
    check('…21 posts, a post twice, and a title for two are refused', failedWith((await change(Array.from({ length: 21 }, (_, i) => ({ ...several[0], id: i + 1 })), 'trash')).answer, 'bad_command')
      && failedWith((await change([several[0], several[0]], 'trash')).answer, 'bad_command') && failedWith((await change([several[0], several[2]], 'edit', { title: 'x' })).answer, 'bad_command'))
    await switches({ slow: 2, limit: 5 })
    const slow = await change([await find('bulk1'), await find('bulk2'), await find('bulk3'), await find('bulk4')], 'add_category', { category: cats[1] })
    check('…past the time budget the rest is reported as not done', slow.codes.join() === 'ok,ok,time,time', slow.codes)
    await switches({})
    check('…and is untouched, while a category was added beside the others', (await find('bulk3')).categories.length === 1 && (await find('bulk1')).categories.length === 2)

    // TC-55: Edit di WordPress.
    const link = async (target: unknown) => command('login', { post: target })
    const open = async (token: unknown, extra = '') => fetch(`${LOGIN}&token=${token}${extra}`, { redirect: 'manual' })
    const editor = `${HOME}wp-admin/post.php?post=${ids.plain}&action=edit`
    const signed = await link(ids.plain)
    const landed = await open(signed.body?.token, `&post=${ids.page}&redirect_to=https://example.org/&url=https://example.org/`)
    check('TC-55: the link lands on that post’s editor, whatever is added to it', landed.status === 302 && landed.headers.get('location') === editor && signed.body?.title === 'jagawp-posts <b>A</b> & B &amp; "C"', [landed.headers.get('location'), signed.body])
    const cookie = [...new Map(landed.headers.getSetCookie().map(line => line.split(';')[0]).map(pair => [pair.slice(0, pair.indexOf('=')), pair])).values()].join('; ')
    check('…and the editor opens', (await fetch(editor, { headers: { cookie }, redirect: 'manual' })).status === 200)
    const attachment = await php<number>(`echo json_encode(wp_insert_post(['post_title' => 'jagawp-posts nav', 'post_type' => 'wp_block', 'post_status' => 'publish']));`)
    const trashedNow = await change([await find('bulk4')], 'trash')
    const none = []
    for (const target of [999_999_999, attachment, post(trashedNow)!.id]) none.push(failedWith(await link(target), 'no_post'))
    for (const target of ['https://example.org', 0, `${ids.plain}`]) none.push(failedWith(await link(target), 'bad_command'))
    check('…a missing or trashed post, another type, and an address give no link', none.every(Boolean), none)
    await php(`wp_delete_post(${attachment}, true);`)
    const vanishing = (await link(ids.bulk3)).body?.token
    await php(`wp_trash_post(${ids.bulk3});`)
    check('…a post trashed after the link was made: the dashboard of WP Admin', (await open(vanishing)).headers.get('location') === `${HOME}wp-admin/`)
    check('…and the plain login lands there too (TC-13)', (await open((await command('login')).body?.token)).headers.get('location') === `${HOME}wp-admin/`)
    check('the dashboard reads every row of the list', (await list({ search: 'jagawp-posts' })).list.posts.every(entry => parsePost(entry) !== null))
  } finally {
    await setOptions(options)
    await php(CLEAN)
  }
  check('everything made here is gone', await php<number>(`echo json_encode((int) $wpdb->get_var("SELECT count(*) FROM $wpdb->posts WHERE post_title LIKE 'jagawp-posts%'"));`) === 0)
  await command('forget')
})
