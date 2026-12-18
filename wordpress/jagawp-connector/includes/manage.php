<?php
// Managing plugins and themes (SPEC section 10): activate, deactivate, and delete, through the functions WordPress's own
// Plugins and Themes screens call. The connector refuses on its own side what the dashboard also hides (TC-26): it never
// deactivates or deletes itself, and never deletes the active theme or its parent. A component is named by its plugin
// file or theme stylesheet, and must be installed before that name is used for anything.

if (!defined('ABSPATH')) {
	exit;
}

/**
 * Signed `manage` command: `{op, kind, file}` → `{}`. `op` is `activate`, `deactivate` (plugins only), or `delete`.
 * Known refusals answer `jagawp_fail(code)`; WordPress's own error messages come as `manage_failed`.
 */
function jagawp_action_manage(array $args): array
{
	$op = $args['op'] ?? null;
	$kind = $args['kind'] ?? null;
	$file = is_string($args['file'] ?? null) ? $args['file'] : '';
	if (!in_array($op, ['activate', 'deactivate', 'delete'], true) || !in_array($kind, ['plugin', 'theme'], true) || ($kind === 'theme' && $op === 'deactivate')) {
		jagawp_fail('bad_command');
	}
	if ($op === 'delete' && !wp_is_file_mod_allowed('jagawp_manage')) {
		jagawp_fail('file_mods');
	}
	// Nothing follows a redirect a plugin makes while it activates (some redirect to a welcome page and exit): the answer
	// stays this command's own, or an empty one that the dashboard settles with the next sync.
	add_filter('wp_redirect', '__return_false', PHP_INT_MAX);
	if ($kind === 'plugin') {
		jagawp_manage_plugin($op, $file);
	} else {
		jagawp_manage_theme($op, $file);
	}
	return [];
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

function jagawp_error_text(WP_Error $error): string
{
	return wp_strip_all_tags(implode(' ', $error->get_error_messages()));
}
