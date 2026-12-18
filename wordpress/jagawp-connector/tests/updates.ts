// TC-17 on the local WordPress (bun run wp:up): plugin, theme, translation, and core updates through the connector
// really change what is installed, and the known refusals give their codes. Then TC-27's previous version of a plugin and a
// theme, and TC-26's install from wordpress.org: a plugin and a theme are downloaded, activated when asked, and removed
// again. Slow: it downgrades WordPress first, and every update and install downloads from wordpress.org.
// Run: bun run connector:test-updates
// It leaves the local site disconnected, on the newest WordPress, with classic-editor, twentytwentyfour, and the
// Indonesian translation installed, and with the theme it found active.
import { buildCommand } from '../../../src/features/sites/protocol'
import { check, enrol, keyPair, run, send, SITE, wp } from './harness'

const OLD_CORE = '7.1.5'
// The WordPress image's opcache looks at changed files every 2 seconds (opcache.revalidate_freq).
const opcache = () => new Promise(resolve => setTimeout(resolve, 3_000))

await run(async () => {
  // Something to update: old versions, and translations dated 2000 (WordPress compares the .po revision dates; wp-cli
  // updates translations after a core update, so they are dated last).
  await wp('core', 'update', `--version=${OLD_CORE}`, '--force')
  await wp('core', 'update-db')
  await wp('plugin', 'install', 'classic-editor', '--version=1.6.5', '--force', '--activate')
  await wp('theme', 'install', 'twentytwentyfour', '--version=1.0', '--force')
  await wp('language', 'core', 'install', 'id_ID').catch(() => '')
  await wp('language', 'plugin', 'install', 'classic-editor', 'id_ID').catch(() => '')
  await wp('eval', `foreach (array_merge(glob(WP_LANG_DIR . '/*.po'), glob(WP_LANG_DIR . '/*/*.po')) as $f) {
    file_put_contents($f, preg_replace('/PO-Revision-Date: \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}(:\\d{2})?[+-]\\d{4}/', 'PO-Revision-Date: 2000-01-01 00:00+0000', file_get_contents($f)));
  }`)

  const { publicKey, privateKey } = await keyPair()
  check('enrolment', (await enrol(publicKey)).ok)
  const command = (action: string, args: Record<string, unknown> = {}) => send(privateKey, buildCommand(SITE, action, args))
  const update = (kind: string, file = '') => command('update', { kind, file })
  const refusedWith = (result: { status: number; body: Record<string, unknown> | null }, code: string) => result.status === 422 && result.body?.code === code
  const state = (await command('state', { refresh: true })).body as {
    wp: string; core: string | null; translations: number
    plugins: { file: string; slug: string; origin: string | null; version: string; update: string | null }[]; themes: { file: string; version: string; update: string | null }[]
  }
  const plugin = state.plugins.find(p => p.file === 'classic-editor/classic-editor.php')
  const theme = state.themes.find(t => t.file === 'twentytwentyfour')
  check('state lists the four updates', state.wp === OLD_CORE && !!state.core && state.translations > 0 && !!plugin?.update && !!theme?.update,
    { wp: state.wp, core: state.core, translations: state.translations, plugin, theme })

  const hello = state.plugins.find(p => p.file === 'hello.php')
  check('state gives a plugin of one file the slug wordpress.org knows it by', hello?.slug === 'hello-dolly' && hello.origin === 'wporg', hello)

  // Known refusals first, while the updates are still there.
  check('a current plugin has no update', (await update('plugin', 'akismet/akismet.php')).body?.code === 'no_update')
  check('an unknown kind has no update', (await update('database')).body?.code === 'no_update')
  await wp('eval', `$t = get_site_transient('update_plugins'); $t->response['hello.php'] = (object) ['slug' => 'hello-dolly', 'plugin' => 'hello.php', 'new_version' => '9.9', 'package' => '']; set_site_transient('update_plugins', $t);`)
  check('an update without a download is refused as such', (await update('plugin', 'hello.php')).body?.code === 'no_package')
  await wp('config', 'set', 'DISALLOW_FILE_MODS', 'true', '--raw', '--type=constant')
  await opcache()
  try {
    const forbidden = await update('plugin', 'classic-editor/classic-editor.php')
    check('a site that forbids file changes refuses', forbidden.status === 422 && forbidden.body?.code === 'file_mods', forbidden)
  } finally {
    await wp('config', 'delete', 'DISALLOW_FILE_MODS', '--type=constant')
    await opcache()
  }

  // TC-17. Translations first: WordPress updates them by itself after any other update.
  const translated = await update('translation')
  const left = ((await command('state', { refresh: true })).body as { translations: number }).translations
  check('a translation update leaves none to do', translated.status === 200 && left === 0, { translated, left })
  const pluginDone = await update('plugin', 'classic-editor/classic-editor.php')
  const pluginNow = await wp('plugin', 'get', 'classic-editor', '--field=version')
  check('a plugin update installs the new version', pluginDone.status === 200 && pluginDone.body?.version === plugin?.update && pluginNow === plugin?.update, { pluginDone, pluginNow })
  check('…and leaves an active plugin active', (await wp('plugin', 'get', 'classic-editor', '--field=status')) === 'active')

  // TC-27: the files of an older version come back from wordpress.org, over the new ones; the plugin stays as active as it was.
  const rollback = (kind: string, file: string, version: string) => command('manage', { op: 'rollback', kind, file, version })
  const classic = 'classic-editor/classic-editor.php'
  const classicNow = () => wp('plugin', 'get', 'classic-editor', '--field=version')
  const back = await rollback('plugin', classic, '1.6.5')
  check('the previous version of a plugin is put back, and the plugin stays active', back.status === 200 && await classicNow() === '1.6.5'
    && await wp('plugin', 'get', 'classic-editor', '--field=status') === 'active', back)
  const absent = await rollback('plugin', classic, '0.0.1-jagawp')
  check('a version wordpress.org does not list is refused, and nothing changes', refusedWith(absent, 'no_version') && await classicNow() === '1.6.5', absent)
  check('trunk is not a version to put back', refusedWith(await rollback('plugin', classic, 'trunk'), 'bad_command') && await classicNow() === '1.6.5')
  await command('state', { refresh: true })
  const forward = await update('plugin', classic)
  check('the plugin can be updated again afterwards', forward.status === 200 && forward.body?.version === plugin?.update && await classicNow() === plugin?.update, forward)
  await wp('plugin', 'deactivate', 'classic-editor')
  const themeDone = await update('theme', 'twentytwentyfour')
  const themeNow = await wp('theme', 'get', 'twentytwentyfour', '--field=version')
  check('a theme update installs the new version', themeDone.status === 200 && themeDone.body?.version === theme?.update && themeNow === theme?.update, { themeDone, themeNow })
  const themeVersion = () => wp('theme', 'get', 'twentytwentyfour', '--field=version')
  const activeBefore = await wp('theme', 'list', '--status=active', '--field=name')
  const themeBack = await rollback('theme', 'twentytwentyfour', '1.0')
  check('the previous version of a theme is put back, and the active theme stays', themeBack.status === 200 && await themeVersion() === '1.0'
    && await wp('theme', 'list', '--status=active', '--field=name') === activeBefore, themeBack)
  await command('state', { refresh: true })
  const themeForward = await update('theme', 'twentytwentyfour')
  check('the theme can be updated again afterwards', themeForward.status === 200 && await themeVersion() === theme?.update, themeForward)
  const coreDone = await update('core')
  const coreNow = await wp('core', 'version')
  check('a core update installs the new version', coreDone.status === 200 && coreDone.body?.version === state.core && coreNow === state.core, { coreDone, coreNow })
  const again = await update('core')
  check('nothing is left to update', again.body?.code === 'no_update', again)

  // TC-26: install from wordpress.org, with a small plugin and a small theme. What the test adds, it removes.
  const manage = (args: Record<string, unknown>) => command('manage', args)
  const install = (kind: string, slug: string, activate = false) => manage({ op: 'install', kind, slug, activate })
  const pluginStatus = (name: string) => wp('plugin', 'get', name, '--field=status').catch(() => 'absent')
  const themeNames = async () => (await wp('theme', 'list', '--field=name')).split('\n')
  const activeTheme = () => wp('theme', 'list', '--status=active', '--field=name')
  // A run that stopped halfway may have left the new theme active: another one first.
  const original = (await activeTheme()) === 'twentytwentyone' ? 'twentytwentyfour' : await activeTheme()
  await wp('theme', 'activate', original)
  await wp('plugin', 'delete', 'hello-dolly').catch(() => '')
  await wp('theme', 'delete', 'twentytwentyone').catch(() => '')

  const planted = await install('plugin', 'hello-dolly')
  check('an install puts a wordpress.org plugin on the site, inactive', planted.status === 200 && await pluginStatus('hello-dolly') === 'inactive', planted)
  check('…and a second one is refused', refusedWith(await install('plugin', 'hello-dolly'), 'already_installed'))
  check('a slug wordpress.org does not host is not found', refusedWith(await install('plugin', 'jagawp-no-such-plugin-zzz'), 'not_found')
    && refusedWith(await install('theme', 'jagawp-no-such-theme-zzz'), 'not_found'))
  await manage({ op: 'delete', kind: 'plugin', file: 'hello-dolly/hello.php' })
  check('an installed plugin is deleted like any other', await pluginStatus('hello-dolly') === 'absent')
  const live = await install('plugin', 'hello-dolly', true)
  check('an install can activate what it installed', live.status === 200 && await pluginStatus('hello-dolly') === 'active', live)
  await manage({ op: 'deactivate', kind: 'plugin', file: 'hello-dolly/hello.php' })
  await manage({ op: 'delete', kind: 'plugin', file: 'hello-dolly/hello.php' })
  // An activation that fails after the download leaves the plugin on the site, and the answer says so.
  const hook = 'jagawp-test-activation.php'
  await wp('eval', `wp_mkdir_p(WPMU_PLUGIN_DIR); file_put_contents(WPMU_PLUGIN_DIR . '/${hook}', "<?php\\nadd_action('activate_hello-dolly/hello.php', function () { throw new Error('Boom saat aktivasi'); });\\n");`)
  try {
    const half = await install('plugin', 'hello-dolly', true)
    check('an activation that fails is said so, and the plugin stays installed', refusedWith(half, 'manage_failed') && String(half.body?.message).startsWith('Terpasang, tetapi')
      && String(half.body?.message).includes('Boom saat aktivasi') && await pluginStatus('hello-dolly') === 'inactive', half)
  } finally {
    await wp('eval', `unlink(WPMU_PLUGIN_DIR . '/${hook}');`)
    await wp('plugin', 'delete', 'hello-dolly').catch(() => '')
  }
  const skin = await install('theme', 'twentytwentyone')
  check('an install puts a wordpress.org theme on the site, not active', skin.status === 200 && (await themeNames()).includes('twentytwentyone') && await activeTheme() === original, skin)
  check('…and a second one is refused', refusedWith(await install('theme', 'twentytwentyone'), 'already_installed'))
  await manage({ op: 'delete', kind: 'theme', file: 'twentytwentyone' })
  const worn = await install('theme', 'twentytwentyone', true)
  check('an install can activate a theme', worn.status === 200 && await activeTheme() === 'twentytwentyone', worn)
  await manage({ op: 'activate', kind: 'theme', file: original })
  await manage({ op: 'delete', kind: 'theme', file: 'twentytwentyone' })
  check('the site is as the test found it', await activeTheme() === original && !(await themeNames()).includes('twentytwentyone') && await pluginStatus('hello-dolly') === 'absent')
  await command('forget')
})
