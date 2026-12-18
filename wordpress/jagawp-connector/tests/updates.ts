// TC-17 on the local WordPress (bun run wp:up): plugin, theme, translation, and core updates through the connector
// really change what is installed, and the known refusals give their codes. Slow: it downgrades WordPress first, and
// every update downloads from wordpress.org. Run: bun run connector:test-updates
// It leaves the local site disconnected, on the newest WordPress, with classic-editor, twentytwentyfour, and the
// Indonesian translation installed.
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
  const state = (await command('state', { refresh: true })).body as {
    wp: string; core: string | null; translations: number
    plugins: { file: string; version: string; update: string | null }[]; themes: { file: string; version: string; update: string | null }[]
  }
  const plugin = state.plugins.find(p => p.file === 'classic-editor/classic-editor.php')
  const theme = state.themes.find(t => t.file === 'twentytwentyfour')
  check('state lists the four updates', state.wp === OLD_CORE && !!state.core && state.translations > 0 && !!plugin?.update && !!theme?.update,
    { wp: state.wp, core: state.core, translations: state.translations, plugin, theme })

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
  await wp('plugin', 'deactivate', 'classic-editor')
  const themeDone = await update('theme', 'twentytwentyfour')
  const themeNow = await wp('theme', 'get', 'twentytwentyfour', '--field=version')
  check('a theme update installs the new version', themeDone.status === 200 && themeDone.body?.version === theme?.update && themeNow === theme?.update, { themeDone, themeNow })
  const coreDone = await update('core')
  const coreNow = await wp('core', 'version')
  check('a core update installs the new version', coreDone.status === 200 && coreDone.body?.version === state.core && coreNow === state.core, { coreDone, coreNow })
  const again = await update('core')
  check('nothing is left to update', again.body?.code === 'no_update', again)
  await command('forget')
})
