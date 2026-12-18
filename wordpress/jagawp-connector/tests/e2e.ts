// The connector on the local WordPress (bun run wp:up), driven by the dashboard's own protocol code.
// Covers TC-05 (refusals change nothing), TC-06 (WebCrypto signatures verify in PHP), TC-13 (login links), and the
// connector's side of enrolment and TC-07 (after a reconnection the old key no longer works), TC-26 (activate,
// deactivate, and delete work, the connector refuses what it must protect, and an install or a rollback refuses before any
// download what it must refuse), and TC-32 (the connector installs only a zip with the hash the signed command carries). The
// downloads of an install, and TC-27's previous version, are in tests/updates.ts; users, maintenance mode, and cleanup (TC-29 to
// TC-31) are in tests/care.ts. Run: bun run connector:test
// It leaves the local site disconnected, with the worktree's connector.
import { buildCommand } from '../../../src/features/sites/protocol'
import { connectorFiles, connectorVersion, sha256, zipConnector } from '../build'
import { AJAX, check, enrol, enrolments, keyPair, refused, run, send, served, SITE, syncConnector, wp } from './harness'

const VERSION = connectorVersion(connectorFiles().find(file => file.path === 'jagawp-connector.php')!.data.toString())
// The WordPress image's opcache looks at changed files every 2 seconds (opcache.revalidate_freq).
const opcache = () => new Promise(resolve => setTimeout(resolve, 3_000))

await run(async () => {
  const first = await keyPair()
  const ping = () => buildCommand(SITE, 'ping')

  // Enrolment.
  const wrong = await enrol(first.publicKey, 'c'.repeat(64))
  check('a refused code shows the dashboard’s message and stores nothing', !wrong.ok && wrong.error === 'Kode koneksi tidak berlaku. Buat kode baru di dashboard.' && wrong.connection === null, wrong)
  check('not connected: commands are refused', refused(await send(first.privateKey, ping()), 'not_connected'))
  const enrolled = await enrol(first.publicKey)
  check('enrolment stores the key and the administrator', enrolled.ok && enrolled.connection?.key === first.publicKey && enrolled.connection?.user === 'admin', enrolled)
  const sent = enrolments.at(-1) ?? {}
  check('enrolment sends the site’s addresses', String(sent.home_url).startsWith('http://localhost') && String(sent.ajax_url).endsWith('/wp-admin/admin-ajax.php') && sent.user === 'admin', sent)

  // TC-05 and TC-06.
  const once = ping()
  const ok = await send(first.privateKey, once)
  check('a signed ping answers with versions', ok.status === 200 && ok.body?.ok === true && typeof ok.body.wp === 'string' && ok.body.connector === VERSION, ok)
  const state = await send(first.privateKey, buildCommand(SITE, 'state', { refresh: true }))
  const body = state.body as { plugins?: { file: string; active: boolean }[]; themes?: { active: boolean }[]; admins?: string[]; file_mods?: boolean; translations?: number } | null
  check('state lists plugins, themes, administrators, and file changes', state.status === 200
    && !!body?.plugins?.some(p => p.file === 'jagawp-connector/jagawp-connector.php' && p.active)
    && body.themes?.filter(t => t.active).length === 1 && !!body.admins?.includes('admin')
    && body.file_mods === true && typeof body.translations === 'number', state)
  check('a repeated id is refused', refused(await send(first.privateKey, once), 'replay'))
  check('a wrong signature is refused', refused(await send(first.privateKey, ping(), s => { s.payload = s.payload.replace('"ping"', '"forget"') }), 'signature'))
  check('another site’s id is refused', refused(await send(first.privateKey, { ...ping(), site: SITE + 1 }), 'site'))
  check('an expired command is refused', refused(await send(first.privateKey, { ...ping(), exp: Math.floor(Date.now() / 1000) - 1 }), 'expired'))
  check('an unknown action is refused', refused(await send(first.privateKey, buildCommand(SITE, 'eval', { code: 'phpinfo();' })), 'action'))
  check('a missing signature is refused', (await fetch(AJAX, { method: 'POST', body: new URLSearchParams({ payload: '{}' }) })).status === 403)
  const stranger = await keyPair()
  check('a forget signed by another key is refused', refused(await send(stranger.privateKey, buildCommand(SITE, 'forget')), 'signature'))
  check('…and changes nothing', (await send(first.privateKey, ping())).status === 200)

  // TC-13: a login link works once, within 60 seconds, for an administrator only, and lands on a clean address.
  const LOGIN = AJAX.replace('action=jagawp', 'action=jagawp_login')
  const open = (token: unknown) => fetch(`${LOGIN}&token=${token}`, { redirect: 'manual' })
  const token = async (user: string) => (await send(first.privateKey, buildCommand(SITE, 'login', { user }))).body?.token
  const link = await token('admin')
  check('login answers a one-time token', typeof link === 'string' && /^[a-f0-9]{64}$/.test(link), link)
  const opened = await open(link)
  const cookies = opened.headers.getSetCookie().join('\n')
  check('the link signs in and lands on the clean wp-admin address', opened.status === 302
    && opened.headers.get('location') === AJAX.replace(/admin-ajax\.php.*$/, '') && cookies.includes('wordpress_logged_in_'), { status: opened.status, location: opened.headers.get('location') })
  check('the link works once', (await open(link)).status === 403)
  check('a made-up token is refused', (await open('d'.repeat(64))).status === 403)
  await wp('user', 'create', 'jagawp-editor', 'jagawp-editor@example.org', '--role=editor', '--porcelain').catch(() => '')
  const notAdmin = await send(first.privateKey, buildCommand(SITE, 'login', { user: 'jagawp-editor' }))
  check('a user who is not an administrator gets no token', notAdmin.status === 422 && notAdmin.body?.code === 'not_admin', notAdmin)
  check('nor does a user who does not exist', (await send(first.privateKey, buildCommand(SITE, 'login', { user: 'nobody-here' }))).body?.code === 'not_admin')
  await wp('user', 'set-role', 'jagawp-editor', 'administrator')
  const demoted = await token('jagawp-editor')
  await wp('user', 'set-role', 'jagawp-editor', 'editor')
  check('a user demoted after the link was made cannot use it', (await open(demoted)).status === 403)
  const late = await token('admin')
  await wp('eval', `set_transient('jagawp_login_' . hash('sha256', '${late}'), ['user' => get_user_by('login', 'admin')->ID, 'exp' => time() - 1], 60);`)
  check('a link older than 60 seconds is refused', (await open(late)).status === 403)
  await wp('user', 'delete', 'jagawp-editor', '--yes')

  // TC-26: plugins and themes. Components made here (no download needed): the actions work, and the connector refuses on
  // its own side what the dashboard also hides.
  const PLUGINS = ['jagawp-dummy', 'jagawp-dummy-php', 'jagawp-dummy-redirect', 'jagawp-dummy-single', 'jagawp-dummy-throws']
  const THEMES = ['jagawp-dummy-child', 'jagawp-dummy-parent']
  await wp('plugin', 'deactivate', ...PLUGINS).catch(() => '')
  const themeNames = async () => (await wp('theme', 'list', '--field=name')).split('\n')
  const activeTheme = () => wp('theme', 'list', '--status=active', '--field=name')
  // A run that stopped halfway may have left a dummy theme active: go back to any other theme first.
  const original = THEMES.includes(await activeTheme()) ? (await themeNames()).find(name => !THEMES.includes(name))! : await activeTheme()
  await wp('theme', 'activate', original)
  await wp('theme', 'delete', ...THEMES).catch(() => '')
  await wp('plugin', 'delete', ...PLUGINS).catch(() => '')
  await wp('eval', `$write = function ($path, $text) { wp_mkdir_p(dirname($path)); file_put_contents($path, $text); };
    $write(WP_PLUGIN_DIR . '/jagawp-dummy/jagawp-dummy.php', "<?php\\n/*\\nPlugin Name: Jagawp Dummy\\nVersion: 1.0\\n*/\\n");
    $write(WP_PLUGIN_DIR . '/jagawp-dummy-php/jagawp-dummy-php.php', "<?php\\n/*\\nPlugin Name: Jagawp Dummy PHP\\nVersion: 1.0\\nRequires PHP: 99.0\\n*/\\n");
    $write(WP_PLUGIN_DIR . '/jagawp-dummy-redirect/jagawp-dummy-redirect.php', "<?php\n/*\nPlugin Name: Jagawp Dummy Redirect\nVersion: 1.0\n*/\nadd_action('activated_plugin', function () { wp_redirect('https://example.org/welcome'); exit; });\n");
    $write(WP_PLUGIN_DIR . '/jagawp-dummy-single.php', "<?php\n/*\nPlugin Name: Jagawp Dummy Single\nVersion: 1.0\n*/\n");
    $write(WP_PLUGIN_DIR . '/jagawp-dummy-throws/jagawp-dummy-throws.php', "<?php\\n/*\\nPlugin Name: Jagawp Dummy Throws\\nVersion: 1.0\\n*/\\nthrow new Error('Boom di plugin');\\n");
    $write(get_theme_root() . '/jagawp-dummy-parent/style.css', "/*\\nTheme Name: Jagawp Dummy Parent\\nVersion: 1.0\\n*/\\n");
    $write(get_theme_root() . '/jagawp-dummy-parent/index.php', "<?php\\n// Silence is golden.\\n");
    $write(get_theme_root() . '/jagawp-dummy-child/style.css', "/*\\nTheme Name: Jagawp Dummy Child\\nTemplate: jagawp-dummy-parent\\nVersion: 1.0\\n*/\\n");`)
  const manage = (op: string, kind: string, file: string) => send(first.privateKey, buildCommand(SITE, 'manage', { op, kind, file }))
  // An install as the dashboard sends it. The default slug is one wordpress.org does not host: a refusal that failed to
  // refuse would find nothing to download.
  const install = (args: Record<string, unknown> = {}) => send(first.privateKey, buildCommand(SITE, 'manage', { op: 'install', kind: 'plugin', slug: 'jagawp-no-such-plugin', activate: false, ...args }))
  // A previous version as the dashboard sends it.
  const rollback = (kind: string, file: string, version: unknown = '1.0') => send(first.privateKey, buildCommand(SITE, 'manage', { op: 'rollback', kind, file, version }))
  const failedWith = (result: { status: number; body: Record<string, unknown> | null }, code: string) => result.status === 422 && result.body?.code === code
  const status = (name: string) => wp('plugin', 'get', name, '--field=status')
  const plugins = async () => (await wp('plugin', 'list', '--field=name')).split('\n')

  // `state` says where wordpress.org hosts a component (`origin`) and a child theme's parent. WordPress's update data is
  // set by hand: `refresh` would ask wordpress.org, which this test must not need.
  await wp('eval', `$plugins = new stdClass(); $plugins->last_checked = time(); $plugins->checked = []; $plugins->response = [];
    $plugins->no_update = [
      'akismet/akismet.php' => (object) ['id' => 'w.org/plugins/akismet', 'slug' => 'akismet', 'plugin' => 'akismet/akismet.php', 'new_version' => '1', 'url' => 'https://wordpress.org/plugins/akismet/', 'package' => ''],
      'jagawp-dummy/jagawp-dummy.php' => (object) ['id' => 'example.com/jagawp-dummy', 'slug' => 'jagawp-dummy', 'plugin' => 'jagawp-dummy/jagawp-dummy.php', 'new_version' => '1', 'url' => 'https://example.com/', 'package' => ''],
      // A plugin of one file, which wordpress.org knows by a slug: the offer says it.
      'jagawp-dummy-single.php' => (object) ['id' => 'w.org/plugins/jagawp-dummy-slug', 'slug' => 'jagawp-dummy-slug', 'plugin' => 'jagawp-dummy-single.php', 'new_version' => '1', 'url' => 'https://wordpress.org/plugins/jagawp-dummy-slug/', 'package' => ''],
    ];
    set_site_transient('update_plugins', $plugins);
    $themes = new stdClass(); $themes->last_checked = time(); $themes->checked = []; $themes->response = [];
    $themes->no_update = [
      'jagawp-dummy-parent' => ['theme' => 'jagawp-dummy-parent', 'new_version' => '1', 'url' => 'https://wordpress.org/themes/jagawp-dummy-parent/', 'package' => ''],
      'jagawp-dummy-child' => ['theme' => 'jagawp-dummy-child', 'new_version' => '1', 'url' => 'https://example.com/child/', 'package' => ''],
    ];
    set_site_transient('update_themes', $themes);`)
  const listed = (await send(first.privateKey, buildCommand(SITE, 'state'))).body as {
    plugins?: { file: string; slug?: string; origin?: string | null; parent?: unknown }[]; themes?: { file: string; origin?: string | null; parent?: string | null }[]
  } | null
  const origins = Object.fromEntries([...listed?.plugins ?? [], ...listed?.themes ?? []].map(c => [c.file, c.origin]))
  check('state says where wordpress.org hosts a plugin or theme', origins['akismet/akismet.php'] === 'wporg' && origins['jagawp-dummy-parent'] === 'wporg', origins)
  check('…and null for the rest: premium, own, and unknown components', origins['jagawp-dummy/jagawp-dummy.php'] === null && origins['jagawp-connector/jagawp-connector.php'] === null
    && origins['jagawp-dummy-child'] === null, origins)
  check('state gives a child theme its parent', listed?.themes?.find(t => t.file === 'jagawp-dummy-child')?.parent === 'jagawp-dummy-parent'
    && listed.themes.find(t => t.file === 'jagawp-dummy-parent')?.parent === null, listed?.themes)
  const slugs = Object.fromEntries((listed?.plugins ?? []).map(c => [c.file, c.slug]))
  check('a plugin hosted by wordpress.org has its slug there, even when it is one file', slugs['jagawp-dummy-single.php'] === 'jagawp-dummy-slug' && slugs['akismet/akismet.php'] === 'akismet', slugs)
  check('…and another has the name of its folder', slugs['jagawp-dummy/jagawp-dummy.php'] === 'jagawp-dummy' && slugs['jagawp-connector/jagawp-connector.php'] === 'jagawp-connector', slugs)

  // TC-27: the previous version. What is refused before anything is downloaded; the downloads are in tests/updates.ts.
  const single = 'jagawp-dummy-single.php'
  const odd: unknown[] = []
  for (const version of ['', 'trunk', 'TRUNK', '1 0', '../1.0', '1.0\n', ' 1.0', 'x'.repeat(61), 5, null]) if (!failedWith(await rollback('plugin', single, version), 'bad_command')) odd.push(version)
  check('a version to put back is a release number: a path, spaces, a final newline, or trunk are refused', odd.length === 0, odd)
  check('…and so is a component without a name, or a kind that is not a plugin or theme', failedWith(await rollback('plugin', '', '1.0'), 'bad_command')
    && failedWith(await rollback('core', 'wordpress', '1.0'), 'bad_command') && failedWith(await send(first.privateKey, buildCommand(SITE, 'manage', { op: 'rollback', kind: 'plugin', file: single })), 'bad_command'))
  check('a component that is not installed has no previous version', failedWith(await rollback('plugin', 'gone/gone.php'), 'not_installed') && failedWith(await rollback('theme', 'jagawp-no-such-theme'), 'not_installed')
    && failedWith(await rollback('plugin', '../../wp-config.php'), 'not_installed'))
  check('the connector does not put another version of itself back', failedWith(await rollback('plugin', 'jagawp-connector/jagawp-connector.php', '0.2.0'), 'connector_self'))
  check('a plugin or theme that wordpress.org does not host has no previous version', failedWith(await rollback('plugin', 'jagawp-dummy/jagawp-dummy.php'), 'not_wporg')
    && failedWith(await rollback('theme', 'jagawp-dummy-child'), 'not_wporg'))
  check('a plugin outside the folder wordpress.org’s package uses is refused: it would be installed beside it', failedWith(await rollback('plugin', single), 'folder_mismatch'))

  const plugin = 'jagawp-dummy/jagawp-dummy.php'
  const activated = await manage('activate', 'plugin', plugin)
  check('a plugin is activated', activated.status === 200 && activated.body?.ok === true && await status('jagawp-dummy') === 'active', activated)
  check('activating it again changes nothing and is not an error', (await manage('activate', 'plugin', plugin)).status === 200 && await status('jagawp-dummy') === 'active')
  const inUse = await manage('delete', 'plugin', plugin)
  check('an active plugin is not deleted', failedWith(inUse, 'plugin_active') && (await plugins()).includes('jagawp-dummy'), inUse)
  const deactivated = await manage('deactivate', 'plugin', plugin)
  check('a plugin is deactivated', deactivated.status === 200 && await status('jagawp-dummy') === 'inactive', deactivated)
  const deleted = await manage('delete', 'plugin', plugin)
  check('an inactive plugin is deleted, files and all', deleted.status === 200 && !(await plugins()).includes('jagawp-dummy'), deleted)
  check('a plugin that is not installed has no action', failedWith(await manage('activate', 'plugin', plugin), 'not_installed'))

  const unmet = await manage('activate', 'plugin', 'jagawp-dummy-php/jagawp-dummy-php.php')
  check('WordPress’s refusal to activate comes with its words', failedWith(unmet, 'manage_failed') && /99/.test(String(unmet.body?.message)) && await status('jagawp-dummy-php') === 'inactive', unmet)
  const threw = await manage('activate', 'plugin', 'jagawp-dummy-throws/jagawp-dummy-throws.php')
  check('a plugin that throws while activating fails with its message, and stays inactive', failedWith(threw, 'manage_failed')
    && String(threw.body?.message).includes('Boom di plugin') && await status('jagawp-dummy-throws') === 'inactive', threw)
  check('…and the site still answers', (await send(first.privateKey, ping())).status === 200)
  const welcome = await manage('activate', 'plugin', 'jagawp-dummy-redirect/jagawp-dummy-redirect.php')
  check('a plugin that redirects and exits while activating gets no redirect, and is active', welcome.status === 200 && welcome.body === null
    && await status('jagawp-dummy-redirect') === 'active', welcome)
  await wp('plugin', 'deactivate', 'jagawp-dummy-redirect')

  const self = 'jagawp-connector/jagawp-connector.php'
  check('the connector is not deactivated from the dashboard', failedWith(await manage('deactivate', 'plugin', self), 'connector_self') && await status('jagawp-connector') === 'active')
  check('the connector is not deleted from the dashboard', failedWith(await manage('delete', 'plugin', self), 'connector_self') && (await plugins()).includes('jagawp-connector'))
  check('a name that is not an installed component is never used as a path', failedWith(await manage('delete', 'plugin', '../../wp-config.php'), 'not_installed')
    && failedWith(await manage('delete', 'theme', '../themes/' + original), 'not_installed') && (await themeNames()).includes(original))
  check('an unknown action, kind, or a theme deactivation is refused', failedWith(await manage('upgrade', 'plugin', plugin), 'bad_command')
    && failedWith(await manage('delete', 'core', 'wordpress'), 'bad_command') && failedWith(await manage('deactivate', 'theme', original), 'bad_command'))
  // Install: what is refused before anything is downloaded.
  const loose: unknown[] = []
  for (const slug of ['', '../x', 'Akismet', 'a b', 'x'.repeat(101), 'akismet\n', 5, null]) if (!failedWith(await install({ slug }), 'bad_command')) loose.push(slug)
  check('an install takes only a wordpress.org slug: a path, capitals, spaces, or a final newline are refused', loose.length === 0, loose)
  check('…and only a yes or no to activate, for a plugin or a theme', failedWith(await install({ activate: 'yes' }), 'bad_command') && failedWith(await install({ kind: 'core' }), 'bad_command'))
  check('what the site has already is not installed again', failedWith(await install({ slug: 'akismet' }), 'already_installed') && failedWith(await install({ kind: 'theme', slug: original }), 'already_installed'))

  const child = 'jagawp-dummy-child'
  const parent = 'jagawp-dummy-parent'
  check('a theme is activated', (await manage('activate', 'theme', child)).status === 200 && await activeTheme() === child)
  check('the active theme is not deleted', failedWith(await manage('delete', 'theme', child), 'active_theme') && (await themeNames()).includes(child))
  check('the parent of the active theme is not deleted', failedWith(await manage('delete', 'theme', parent), 'parent_theme') && (await themeNames()).includes(parent))
  check('a theme that is not installed has no action', failedWith(await manage('activate', 'theme', 'jagawp-no-such-theme'), 'not_installed'))
  check('another theme takes over', (await manage('activate', 'theme', original)).status === 200 && await activeTheme() === original)
  await wp('config', 'set', 'DISALLOW_FILE_MODS', 'true', '--raw', '--type=constant')
  await opcache()
  try {
    check('a site that forbids file changes refuses a deletion', failedWith(await manage('delete', 'theme', child), 'file_mods') && (await themeNames()).includes(child))
    check('…and an install', failedWith(await install(), 'file_mods'))
    check('…and a previous version', failedWith(await rollback('plugin', 'jagawp-dummy-single.php'), 'file_mods'))
    check('…but not an activation', (await manage('activate', 'theme', parent)).status === 200 && await activeTheme() === parent)
  } finally {
    await wp('config', 'delete', 'DISALLOW_FILE_MODS', '--type=constant')
    await opcache()
  }
  await manage('activate', 'theme', original)
  check('an inactive theme is deleted', (await manage('delete', 'theme', child)).status === 200 && !(await themeNames()).includes(child))
  check('…and so is its parent once nothing needs it', (await manage('delete', 'theme', parent)).status === 200 && !(await themeNames()).includes(parent) && await activeTheme() === original)
  await wp('plugin', 'delete', 'jagawp-dummy-php', 'jagawp-dummy-redirect', 'jagawp-dummy-single', 'jagawp-dummy-throws')

  // TC-32: the connector updates itself only from its dashboard's zip with the signed hash.
  const next = `${VERSION}.1`
  served.zip = zipConnector(connectorFiles().map(file => file.path === 'jagawp-connector.php'
    ? { ...file, data: Buffer.from(file.data.toString().replaceAll(VERSION, next)) } : file))
  const selfUpdate = (args: Record<string, unknown>) => send(first.privateKey, buildCommand(SITE, 'update', { kind: 'connector', version: next, sha256: sha256(served.zip), ...args }))
  const installed = async () => JSON.parse(await wp('plugin', 'get', 'jagawp-connector', '--fields=version,status', '--format=json')) as { version: string; status: string }
  check('state says the connector can update itself', (state.body as { self_update?: boolean } | null)?.self_update === true, state.body)
  const wrongHash = await selfUpdate({ sha256: sha256(Buffer.from('another zip')) })
  check('a zip with another checksum is refused and installs nothing (TC-32)', wrongHash.status === 422 && wrongHash.body?.code === 'checksum'
    && served.downloads === 1 && (await installed()).version === VERSION, wrongHash)
  check('a version that is not newer is refused before any download', (await selfUpdate({ version: VERSION })).body?.code === 'no_update' && served.downloads === 1)
  served.redirect = true
  const redirected = await selfUpdate({})
  check('a redirect is not followed', redirected.status === 422 && redirected.body?.code === 'update_failed' && (await installed()).version === VERSION, redirected)
  served.redirect = false
  const updated = await selfUpdate({})
  check('the zip with the signed hash installs, and the connector stays active', updated.status === 200 && updated.body?.version === next
    && JSON.stringify(await installed()) === JSON.stringify({ version: next, status: 'active' }), updated)
  await opcache()
  check('…and answers as the new version, with the same key', (await send(first.privateKey, ping())).body?.connector === next)
  await syncConnector()
  await opcache()

  // TC-07, connector side: a new code replaces the key.
  const second = await keyPair()
  check('reconnecting with a new code', (await enrol(second.publicKey)).ok)
  check('the old key no longer works', refused(await send(first.privateKey, ping()), 'signature'))
  check('the new key works', (await send(second.privateKey, ping())).status === 200)

  // Forget.
  check('forget answers ok', (await send(second.privateKey, buildCommand(SITE, 'forget'))).status === 200)
  check('after forget, commands are refused', refused(await send(second.privateKey, ping()), 'not_connected'))
})
