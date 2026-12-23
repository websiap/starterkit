// TC-59 and TC-62 to TC-67 on the local WordPress (bun run wp:up): the connector's side of a sent article, driven by the
// dashboard's own protocol code with the blocks blocks.ts makes. A must-use plugin written here takes permissions away, slows a
// save, and ends a request where a test asks. What these checks create or set, they put back.
// Run: bun run connector:test. It leaves the local site disconnected.
import { createHash } from 'node:crypto'
import { blocksOf } from '../../../src/features/siteposts/blocks'
import type { RichDoc } from '../../../src/features/siteposts/richtext'
import { buildCommand } from '../../../src/features/sites/protocol'
import { check, enrol, failedWith, images, keyPair, php, run, send, SITE } from './harness'
import vectors from './vectors.json'

/** `stop`: the hook at which the request ends without an answer; `slow`: seconds the first save of a new post takes. */
type Switches = { deny?: string[]; stop?: string; slow?: number }
const MU = `<?php
$t = json_decode((string) get_option('jagawp_articles_test'), true) ?: [];
add_filter('user_has_cap', static fn ($caps) => array_diff_key($caps, array_flip($t['deny'] ?? [])));
add_shortcode('jagawp_articles', static fn () => 'SHORTCODE-RAN');
if (isset($t['stop'])) { add_action($t['stop'], static function (...$args) use ($t): void {
  if ($t['stop'] === 'deleted_post_meta' && $args[2] !== '_jagawp_unfinished') { return; }
  if ($t['stop'] === 'set_object_terms' && $args[3] !== 'post_tag') { return; }
  http_response_code(500); die('stopped'); }, 10, 4); }
if (isset($t['slow'])) { add_action('save_post_post', static function ($id, $post, $update) use ($t): void { if (!$update) { sleep($t['slow']); } }, 10, 3); }
add_action('transition_post_status', static function ($new, $old, $post): void { if ($new !== $old && $post->post_type === 'post') { $seen = (array) get_option('jagawp_articles_log', []); $seen[] = $old . '>' . $new; update_option('jagawp_articles_log', $seen, false); } }, 10, 3);
`
const CLEAN = `
  require_once ABSPATH . 'wp-admin/includes/user.php';
  foreach ($wpdb->get_col("SELECT ID FROM $wpdb->posts WHERE post_title LIKE 'jagawp-articles%' AND post_type IN ('attachment', 'post')") as $id) { get_post_type((int) $id) === 'attachment' ? wp_delete_attachment((int) $id, true) : wp_delete_post((int) $id, true); }
  foreach (get_terms(['taxonomy' => ['category', 'post_tag'], 'hide_empty' => false, 'name__like' => 'jagawp-articles']) as $term) { wp_delete_term($term->term_id, $term->taxonomy); }
  foreach (['editor', 'reader'] as $name) { if ($u = get_user_by('login', 'jagawp-articles-' . $name)) { wp_delete_user($u->ID); } }
  @unlink(WPMU_PLUGIN_DIR . '/jagawp-articles-test.php'); delete_option('jagawp_articles_test'); delete_option('jagawp_articles_log');`

type Stored = {
  status: string; title: string; content: string; excerpt: string; author: number; date: string; gmt: string; categories: number[]; tags: string[]; shown: string
  image: null | { id: number; alt: string; sha: string; author: number; file: string; mime: string }; unfinished: boolean
}
type Post = { id: number; status: string; link: string | null }

await run(async () => {
  const { publicKey, privateKey } = await keyPair()
  check('enrolment', (await enrol(publicKey)).ok)
  const command = (action: string, args: Record<string, unknown> = {}) => send(privateKey, buildCommand(SITE, action, { user: 'admin', ...args }))
  await php(CLEAN)
  const zone = await php<{ timezone_string: string; gmt_offset: string }>(`echo json_encode(['timezone_string' => get_option('timezone_string'), 'gmt_offset' => get_option('gmt_offset')]);`)
  const switches = (values: Switches) => php(`update_option('jagawp_articles_test', base64_decode('${Buffer.from(JSON.stringify(values)).toString('base64')}')); update_option('jagawp_articles_log', [], false);`)
  const log = () => php<string[]>(`echo json_encode(array_values((array) get_option('jagawp_articles_log')));`)
  /** The posts a key has on the site, as the database holds them. */
  const stored = (key: string) => php<(Stored & { id: number })[]>(`$out = [];
    foreach ($wpdb->get_col($wpdb->prepare("SELECT post_id FROM $wpdb->postmeta WHERE meta_key = '_jagawp_article' AND meta_value = %s", '${key}')) as $id) {
      $p = get_post($id); $image = (int) get_post_thumbnail_id($id); $GLOBALS['post'] = $p; setup_postdata($p);
      $out[] = ['id' => $p->ID, 'status' => $p->post_status, 'title' => $p->post_title, 'content' => $p->post_content, 'excerpt' => $p->post_excerpt, 'author' => (int) $p->post_author, 'date' => $p->post_date, 'gmt' => $p->post_date_gmt,
        'categories' => wp_get_post_categories($id), 'tags' => wp_get_post_tags($id, ['fields' => 'names']), 'shown' => apply_filters('the_content', $p->post_content),
        'image' => $image ? ['id' => $image, 'alt' => get_post_meta($image, '_wp_attachment_image_alt', true), 'sha' => hash_file('sha256', get_attached_file($image)), 'author' => (int) get_post($image)->post_author, 'file' => basename(get_attached_file($image)), 'mime' => get_post_mime_type($image)] : null,
        'unfinished' => get_post_meta($id, '_jagawp_unfinished', true) !== ''];
    } echo json_encode($out);`)

  try {
    const made = await php<{ editor: number; reader: number; admin: number; cats: number[]; byDefault: number; jpeg: string; jpeg2: string; png: string }>(`
      wp_mkdir_p(WPMU_PLUGIN_DIR); file_put_contents(WPMU_PLUGIN_DIR . '/jagawp-articles-test.php', base64_decode('${Buffer.from(MU).toString('base64')}'));
      update_option('timezone_string', 'Asia/Makassar');
      $user = static fn ($name, $role) => wp_insert_user(['user_login' => 'jagawp-articles-' . $name, 'user_pass' => wp_generate_password(24), 'user_email' => $name . '-articles@example.test', 'display_name' => 'Sekar ' . $name, 'role' => $role]);
      $cats = []; foreach (['Kabar', 'Tips & Trik'] as $n) { $cats[] = wp_insert_term('jagawp-articles ' . $n, 'category')['term_id']; }
      $draw = static function ($make, $red) { $i = imagecreatetruecolor(1200, 675); imagefill($i, 0, 0, imagecolorallocate($i, $red, 90, 40)); ob_start(); $make($i); return base64_encode(ob_get_clean()); };
      echo json_encode(['editor' => $user('editor', 'editor'), 'reader' => $user('reader', 'subscriber'), 'admin' => get_user_by('login', 'admin')->ID, 'cats' => $cats, 'byDefault' => (int) get_option('default_category'),
        'jpeg' => $draw('imagejpeg', 200), 'jpeg2' => $draw('imagejpeg', 20), 'png' => $draw('imagepng', 200)]);`)
    await switches({})

    let next = 0
    const newKey = () => createHash('md5').update(`${Date.now()}-${next++}`).digest('hex')
    const token = 'c'.repeat(64)
    /** An image the fake dashboard serves, and what the command says of it. */
    const image = (data: string, over: Record<string, unknown> = {}) => {
      const bytes = Buffer.from(data, 'base64'), id = ++next
      images.set(id, { token, data: bytes })
      return { id, token, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), alt: 'Kain "batik" <cokelat>', ...over }
    }
    const everything = vectors.articles.documents.map(example => example.blocks).join('\n\n')
    const article = (over: Record<string, unknown> = {}) => ({
      key: newKey(), title: `jagawp-articles ${++next}`, content: Buffer.from(everything).toString('base64'), excerpt: '', tags: [], author: made.admin, categories: [made.cats[0]], status: 'publish', at: null, image: null, ...over,
    })
    const create = (args: Record<string, unknown>) => command('article_create', args)
    const postOf = (result: { body: Record<string, unknown> | null }) => (result.body?.post ?? null) as Post | null

    // What the dialog offers.
    type Options = { authors: { id: number; name: string }[]; author: number; categories: { id: number; name: string }[]; timezone: string; cron_late: boolean }
    const [first, again] = await Promise.all([command('article_options', { author: 0, categories: [] }), command('article_options', { author: made.editor, categories: [made.cats[1], 999999] })]) as unknown as { status: number; body: Options }[]
    check('options start from the login user and the default category', first.status === 200 && first.body.author === made.admin && first.body.categories.length === 1 && first.body.categories[0].id === made.byDefault && first.body.timezone === 'Asia/Makassar', first)
    check('only those who may write posts are offered as authors', first.body.authors.some(a => a.id === made.editor && a.name === 'Sekar editor') && !first.body.authors.some(a => a.id === made.reader), first.body.authors)
    check('the last choices come back, without a category that is gone', again.body.author === made.editor && JSON.stringify(again.body.categories) === JSON.stringify([{ id: made.cats[1], name: 'jagawp-articles Tips & Trik' }]), again.body)

    // TC-62, TC-63: everything in place, and published last.
    const picture = image(made.jpeg)
    const full = article({ title: `jagawp-articles "Judul" <b> & \\ 'x' 🙂`, excerpt: 'Ringkas "satu" \\ dua', tags: ['jagawp-articles baru', 'jagawp-articles R&D'], author: made.editor, categories: made.cats, image: picture })
    const sent = await create(full), post = postOf(sent), [row] = await stored(full.key)
    check('a sent article is published with its link', sent.status === 200 && post?.status === 'publish' && !!post.link?.startsWith('http') && row?.status === 'publish' && !row.unfinished, [sent, row?.status])
    check('it was public only once it was complete', JSON.stringify(await log()) === JSON.stringify(['new>draft', 'draft>publish']), await log())
    check('the content is stored exactly as it was sent', row.content === everything, row.content)
    check('title and excerpt read as typed', row.title === `jagawp-articles "Judul" &lt;b&gt; & \\ 'x' 🙂` && row.excerpt === 'Ringkas "satu" \\ dua', [row.title, row.excerpt])
    check('author, categories, and new tags are set', row.author === made.editor && JSON.stringify([...row.categories].sort()) === JSON.stringify([...made.cats].sort()) && row.tags.length === 2 && row.tags.includes('jagawp-articles baru'), row)
    check('the image is the featured image, with its description, under the author', row.image?.sha === picture.sha256 && row.image.alt === 'Kain "batik"' && row.image.author === made.editor && /^jagawp-articles-judul-x(-\d+)?\.jpg$/.test(row.image.file), row.image)

    // TC-59.
    const typed = blocksOf({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '[jagawp_articles] dan [gallery]' }] }] } satisfies RichDoc)
    const shortcode = article({ content: Buffer.from(typed).toString('base64') })
    await create(shortcode)
    const [plain] = await stored(shortcode.key)
    check('a shortcode in the text shows as text (TC-59)', plain?.status === 'publish' && !plain.shown.includes('SHORTCODE-RAN') && /(\[|&#0?91;)jagawp_articles\]/.test(plain.shown), plain?.shown)
    const refusals: [string, Record<string, unknown>, string][] = [
      ...vectors.articles.refused.filter(example => ['a script', 'another block', 'an event handler', 'a shortcode'].includes(example.name)).map(example =>
        [`content with ${example.name}`, { content: Buffer.from(example.content).toString('base64') }, 'bad_content'] as [string, Record<string, unknown>, string]),
      ['content that is not base64', { content: '***' }, 'bad_content'],
      ['more than 40,000 bytes', { content: Buffer.from(`<!-- wp:paragraph -->\n<p>${'x'.repeat(40_000)}</p>\n<!-- /wp:paragraph -->`).toString('base64') }, 'bad_content'],
      ['an author who may not write', { author: made.reader }, 'bad_author'], ['an author who is not there', { author: 999999 }, 'bad_author'],
      ['a category that is gone', { categories: [999999] }, 'no_category'], ['no category', { categories: [] }, 'bad_command'],
      ['a time that has passed', { status: 'future', at: Math.floor(Date.now() / 1000) - 60 }, 'past_time'], ['a schedule without a time', { status: 'future' }, 'bad_command'],
      ['another status', { status: 'private' }, 'bad_command'], ['a key that is not one', { key: 'x' }, 'bad_command'],
    ]
    const refusedBefore = await php<number>(`echo json_encode((int) $wpdb->get_var("SELECT count(*) FROM $wpdb->posts"));`)
    const answers = await Promise.all(refusals.map(([, over]) => create(article(over))))
    refusals.forEach(([name, , code], index) => check(`refused: ${name}`, failedWith(answers[index], code), answers[index]))
    check('a refused article leaves nothing on the site', await php<number>(`echo json_encode((int) $wpdb->get_var("SELECT count(*) FROM $wpdb->posts"));`) === refusedBefore)
    await switches({ deny: ['publish_posts'] })
    const [mayNot, draft] = await Promise.all([create(article()), create(article({ status: 'draft' }))])
    check('publishing needs the permission to publish, a draft does not', failedWith(mayNot, 'no_permission') && postOf(draft)?.status === 'draft' && postOf(draft)?.link === null, [mayNot, draft])

    // TC-65: one key, one post.
    await switches({ slow: 2 })
    const twice = article({ image: image(made.jpeg) })
    const pair = Promise.all([create(twice), create(twice)])
    await new Promise(resolve => setTimeout(resolve, 900))
    const during = await command('article_find', { key: twice.key })
    const [one, two] = await pair
    await switches({})
    check('a look-up during a send says it is still at work', failedWith(during, 'busy'), during)
    check('the same key at the same time makes one post (TC-65)', one.status === 200 && two.status === 200 && postOf(one)!.id === postOf(two)!.id && (await stored(twice.key)).length === 1, [one, two])
    const repeated = await create({ ...twice, title: 'jagawp-articles lain', status: 'draft' })
    check('a repeated send answers the post and changes nothing', postOf(repeated)?.id === postOf(one)!.id && (await stored(twice.key))[0].status === 'publish', repeated)

    // TC-62, TC-67: an image that is not the one announced; then the next try finishes the same post.
    const image404 = image(made.jpeg); images.delete(image404.id)
    const other = image(made.jpeg); images.get(other.id)!.data = Buffer.from(made.jpeg2, 'base64')
    const png = image(made.png)
    const [missing, swapped, notJpeg] = [article({ image: image404 }), article({ image: other }), article({ image: png })]
    const [r404, rSwapped, rPng] = await Promise.all([create(missing), create(swapped), create(notJpeg)])
    check('refused: an image the dashboard does not give', failedWith(r404, 'image_fetch') && String(r404.body?.message).includes('404'), r404)
    check('refused: an image with another SHA-256, and one that is not a JPEG', failedWith(rSwapped, 'bad_image') && failedWith(rPng, 'bad_image'), [rSwapped, rPng])
    const [half] = await stored(missing.key)
    check('without its image nothing is public (TC-67)', half?.status === 'draft' && half.unfinished && !half.image, half)
    check('a look-up does not count a half-made post', (await command('article_find', { key: missing.key })).body?.post === null)
    const finished = await create({ ...missing, title: 'jagawp-articles selesai', image: image(made.jpeg) })
    const [done] = await stored(missing.key)
    check('the next try finishes the same post', postOf(finished)?.id === half.id && done.status === 'publish' && done.title === 'jagawp-articles selesai' && !!done.image && !done.unfinished, [finished, done])

    // TC-67: the request dies halfway, before the tags; the image it stored is kept, or replaced when it changed.
    for (const [name, data] of [['the same image', made.jpeg], ['another image', made.jpeg2]] as const) {
      await switches({ stop: 'set_object_terms' })
      const stopped = article({ tags: ['jagawp-articles baru'], image: image(made.jpeg) })
      const dead = await create(stopped)
      const [left] = await stored(stopped.key)
      await switches({})
      const resumed = await create({ ...stopped, image: image(data) })
      const [whole] = await stored(stopped.key)
      const files = await php<number>(`echo json_encode((int) $wpdb->get_var("SELECT count(*) FROM $wpdb->posts WHERE post_type = 'attachment' AND post_parent = ${left.id}"));`)
      check(`a send that dies halfway leaves an unfinished draft, and the next try completes it with ${name}`,
        dead.status === 500 && left.status === 'draft' && left.unfinished && postOf(resumed)?.id === left.id && whole.status === 'publish' && whole.tags.length === 1
        && whole.image?.sha === createHash('sha256').update(Buffer.from(data, 'base64')).digest('hex') && (whole.image.id === left.image?.id) === (data === made.jpeg) && files === 1, [dead, left, resumed, whole, files])
    }

    // TC-66: the post is finished but the answer is lost.
    await switches({ stop: 'deleted_post_meta' })
    const lost = article()
    const silent = await create(lost)
    await switches({})
    const found = await command('article_find', { key: lost.key })
    check('after a lost answer the look-up finds the post (TC-66)', silent.status === 500 && postOf(found)?.status === 'publish' && !!postOf(found)?.link, [silent, found])
    check('a look-up of an unknown key finds nothing', (await command('article_find', { key: newKey() })).body?.post === null)

    // TC-68: a moment, on this site's clock.
    const at = Math.floor(Date.now() / 1000) + 3 * 86_400
    const scheduled = article({ status: 'future', at })
    const planned = await create(scheduled), [waiting] = await stored(scheduled.key)
    const wall = (offset: number) => new Date((at + offset * 3600) * 1000).toISOString().slice(0, 19).replace('T', ' ')
    check('a scheduled article waits for its moment, on the site\'s clock (TC-68)', postOf(planned)?.status === 'future' && waiting.status === 'future' && waiting.gmt === wall(0) && waiting.date === wall(8), [planned, waiting])

    // The trash, and an editor that is open.
    const binned = article(), trashed = postOf(await create(binned))!
    await php(`wp_trash_post(${trashed.id});`)
    const inTrash = await create(binned), seen = await command('article_find', { key: binned.key })
    check('a post in the trash is answered, not made again', postOf(inTrash)?.status === 'trash' && postOf(inTrash)?.id === trashed.id && postOf(seen)?.status === 'trash', [inTrash, seen])
    await php(`wp_delete_post(${trashed.id}, true);`)
    const remade = await create(binned)
    check('one deleted for good is made again by another send', postOf(remade)?.status === 'publish' && postOf(remade)!.id !== trashed.id, remade)
    const opened = article({ image: image(made.png) })
    await create(opened)
    const [draftRow] = await stored(opened.key)
    await php(`update_post_meta(${draftRow.id}, '_edit_lock', time() . ':${made.editor}');`)
    check('a half-made draft open in the editor is not written over', failedWith(await create({ ...opened, image: null }), 'post_open'))
    await php(`delete_post_meta(${draftRow.id}, '_edit_lock'); wp_trash_post(${draftRow.id});`)
    const fresh = await create({ ...opened, image: null })
    check('a half-made draft in the trash stays there, and the article starts again', postOf(fresh)?.status === 'publish' && postOf(fresh)!.id !== draftRow.id, fresh)
  } finally {
    await php(`${CLEAN} update_option('timezone_string', '${zone.timezone_string}'); update_option('gmt_offset', '${zone.gmt_offset}');`)
  }
})
