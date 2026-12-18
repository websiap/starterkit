<?php
// Managing plugins and themes (SPEC section 10): install from wordpress.org, activate, deactivate, and delete, through the
// functions WordPress's own Plugins and Themes screens call. The connector refuses on its own side what the dashboard
// also hides (TC-26): it never deactivates or deletes itself, and never deletes the active theme or its parent. An
// installed component is named by its plugin file or theme stylesheet, and must be installed before that name is used for
// anything. A new one is named by its wordpress.org slug: the download address comes from wordpress.org, never from the
// command.

if (!defined('ABSPATH')) {
	exit;
}

/**
 * Signed `manage` command → `{}`. `{op, kind, file}`: `activate`, `deactivate` (plugins only), or `delete`.
 * `{op: 'install', kind, slug, activate}`: installs from wordpress.org, and activates when `activate` is true.
 * Known refusals answer `jagawp_fail(code)`; WordPress's own error messages come as `manage_failed`.
 */
function jagawp_action_manage(array $args): array
{
	$op = $args['op'] ?? null;
	$kind = $args['kind'] ?? null;
	$file = is_string($args['file'] ?? null) ? $args['file'] : '';
	$slug = is_string($args['slug'] ?? null) ? $args['slug'] : '';
	if (!in_array($op, ['install', 'activate', 'deactivate', 'delete'], true) || !in_array($kind, ['plugin', 'theme'], true) || ($kind === 'theme' && $op === 'deactivate')) {
		jagawp_fail('bad_command');
	}
	// \A and \z, not ^ and $: PHP's $ also matches before a final newline.
	if ($op === 'install' && (!preg_match('/\A[a-z0-9][a-z0-9_-]{0,99}\z/', $slug) || !is_bool($args['activate'] ?? false))) {
		jagawp_fail('bad_command');
	}
	if (($op === 'delete' || $op === 'install') && !wp_is_file_mod_allowed('jagawp_manage')) {
		jagawp_fail('file_mods');
	}
	// Nothing follows a redirect a plugin makes while it activates (some redirect to a welcome page and exit): the answer
	// stays this command's own, or an empty one that the dashboard settles with the next sync.
	add_filter('wp_redirect', '__return_false', PHP_INT_MAX);
	if ($op === 'install') {
		jagawp_manage_install($kind, $slug, ($args['activate'] ?? false) === true);
	} elseif ($kind === 'plugin') {
		jagawp_manage_plugin($op, $file);
	} else {
		jagawp_manage_theme($op, $file);
	}
	return [];
}

/**
 * Installs what wordpress.org hosts under `$slug`, as Plugins > Add New and Themes > Add New do: the address comes from
 * wordpress.org's own answer, and only a download from its own host is used. Then activates it when asked; a component
 * that installed but did not activate is said so, since it is on the site now.
 */
function jagawp_manage_install(string $kind, string $slug, bool $activate): void
{
	require_once ABSPATH . 'wp-admin/includes/plugin.php';
	require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';
	require_once ABSPATH . 'wp-admin/includes/plugin-install.php';
	require_once ABSPATH . 'wp-admin/includes/theme.php';

	// What wordpress.org hosts goes into a folder named after its slug.
	if ($kind === 'plugin' ? file_exists(WP_PLUGIN_DIR . '/' . $slug) : wp_get_theme($slug)->exists()) {
		jagawp_fail('already_installed');
	}
	$api = $kind === 'plugin'
		? plugins_api('plugin_information', ['slug' => $slug, 'fields' => ['sections' => false]])
		: themes_api('theme_information', ['slug' => $slug, 'fields' => ['sections' => false, 'tags' => false]]);
	if (is_wp_error($api)) {
		// wordpress.org answers 404 "Plugin not found." or "Theme not found" for a slug it does not host.
		$words = jagawp_error_text($api);
		jagawp_fail(stripos($words, 'not found') !== false ? 'not_found' : 'manage_failed', $words);
	}
	$link = is_object($api) ? (string) ($api->download_link ?? '') : '';
	$address = wp_parse_url($link);
	if (($address['scheme'] ?? '') !== 'https' || ($address['host'] ?? '') !== 'downloads.wordpress.org') {
		jagawp_fail('manage_failed', 'wordpress.org tidak memberi alamat unduhan yang sah.');
	}

	$skin = new WP_Ajax_Upgrader_Skin();
	$upgrader = $kind === 'plugin' ? new Plugin_Upgrader($skin) : new Theme_Upgrader($skin);
	$result = jagawp_guard(fn() => $upgrader->install($link));
	if (is_wp_error($result) && $result->get_error_code() === 'folder_exists') {
		jagawp_fail('already_installed');
	}
	jagawp_check_upgrade($result, $skin, 'manage_failed', 'WordPress tidak menyelesaikan pemasangan.');
	if (!$activate) {
		return;
	}
	try {
		// The upgrader knows what it just installed: a plugin's main file, a theme's stylesheet.
		$named = $kind === 'plugin' ? $upgrader->plugin_info() : $upgrader->theme_info();
		if (!$named) {
			jagawp_fail('manage_failed', 'WordPress tidak menunjukkan apa yang baru dipasang.');
		}
		if ($kind === 'plugin') {
			jagawp_manage_plugin('activate', $named);
		} else {
			jagawp_manage_theme('activate', $named->get_stylesheet());
		}
	} catch (Jagawp_Failure $failure) {
		jagawp_fail('manage_failed', 'Terpasang, tetapi tidak bisa diaktifkan: ' . ($failure->getMessage() ?: $failure->code_name));
	}
}

function jagawp_manage_plugin(string $op, string $file): void
{
	require_once ABSPATH . 'wp-admin/includes/plugin.php';
	if (!array_key_exists($file, get_plugins())) {
		jagawp_fail('not_installed');
	}
	if ($op !== 'activate' && $file === plugin_basename(JAGAWP_FILE)) {
		jagawp_fail('connector_self');
	}

	if ($op === 'activate') {
		$result = jagawp_guard(fn() => activate_plugin($file));
		// A plugin that printed something while it activated is active all the same: WordPress only warns about it.
		if (is_wp_error($result) && $result->get_error_code() !== 'unexpected_output') {
			jagawp_fail('manage_failed', jagawp_error_text($result));
		}
		if (!is_plugin_active($file)) {
			jagawp_fail('manage_failed', 'Plugin tidak aktif setelah diaktifkan.');
		}
	} elseif ($op === 'deactivate') {
		jagawp_guard(fn() => deactivate_plugins($file));
		if (is_plugin_active($file)) {
			jagawp_fail('manage_failed', 'Plugin masih aktif setelah dinonaktifkan.');
		}
	} else {
		// Like the Plugins screen: only an inactive plugin is deleted. Its own uninstall routine runs, as there.
		if (is_plugin_active($file)) {
			jagawp_fail('plugin_active');
		}
		jagawp_filesystem();
		jagawp_check_deleted(jagawp_guard(fn() => delete_plugins([$file])));
		wp_clean_plugins_cache(false);
	}
}

function jagawp_manage_theme(string $op, string $stylesheet): void
{
	if (!isset(wp_get_themes()[$stylesheet])) {
		jagawp_fail('not_installed');
	}

	if ($op === 'activate') {
		$requirements = validate_theme_requirements($stylesheet);
		if (is_wp_error($requirements)) {
			jagawp_fail('manage_failed', jagawp_error_text($requirements));
		}
		jagawp_guard(fn() => switch_theme($stylesheet));
		if (get_stylesheet() !== $stylesheet) {
			jagawp_fail('manage_failed', 'Tema tidak aktif setelah diaktifkan.');
		}
		return;
	}

	if ($stylesheet === get_stylesheet()) {
		jagawp_fail('active_theme');
	}
	// The active theme's parent: a child theme does not work without it.
	if ($stylesheet === get_template()) {
		jagawp_fail('parent_theme');
	}
	require_once ABSPATH . 'wp-admin/includes/theme.php';
	jagawp_filesystem();
	jagawp_check_deleted(jagawp_guard(fn() => delete_theme($stylesheet)));
	wp_clean_themes_cache(false);
}

/**
 * Runs WordPress's own code for a change. An exception or error it throws (a plugin's own code, usually, while it
 * activates or deactivates) becomes a failure with its message, instead of a fatal error with no answer.
 */
function jagawp_guard(callable $work): mixed
{
	try {
		return $work();
	} catch (Throwable $error) {
		jagawp_fail('manage_failed', $error->getMessage());
	}
}

/** As the AJAX delete of the Plugins and Themes screens: files can be deleted only when WordPress needs no credentials. */
function jagawp_filesystem(): void
{
	require_once ABSPATH . 'wp-admin/includes/file.php';
	ob_start();
	$credentials = request_filesystem_credentials('');
	ob_end_clean();
	if ($credentials === false || !WP_Filesystem($credentials)) {
		jagawp_fail('credentials');
	}
}

/** A delete's result: true when it was done; WordPress's error, or false or null for a failure without words. */
function jagawp_check_deleted(mixed $result): void
{
	if ($result !== true) {
		jagawp_fail('manage_failed', is_wp_error($result) ? jagawp_error_text($result) : 'Penghapusan tidak selesai.');
	}
}

/** An error's messages, then the details WordPress adds as text (why a package could not be installed, what a request said). */
function jagawp_error_text(WP_Error $error): string
{
	$parts = $error->get_error_messages();
	foreach ($error->get_error_codes() as $code) {
		$data = $error->get_error_data($code);
		if (is_string($data) && $data !== '') {
			$parts[] = $data;
		}
	}
	return wp_strip_all_tags(implode(' ', $parts));
}
