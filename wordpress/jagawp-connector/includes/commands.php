<?php
// Signed commands from the dashboard, through admin-ajax.php so WordPress loads as in its admin (premium plugins
// register their updaters there). A fixed list of actions: none runs code or writes an arbitrary file, except
// `restore_step`, which writes only what this site's own signed backup holds (includes/restore.php).

if (!defined('ABSPATH')) {
	exit;
}

add_action('wp_ajax_nopriv_jagawp', 'jagawp_handle_command');
add_action('wp_ajax_jagawp', 'jagawp_handle_command');

/** Action name => handler(array $args): array, answered as JSON with `ok: true`. */
function jagawp_actions(): array
{
	return [
		'ping' => 'jagawp_action_ping',
		'state' => 'jagawp_action_state',
		'forget' => 'jagawp_action_forget',
		'login' => 'jagawp_action_login',
		'update' => 'jagawp_action_update',
		'manage' => 'jagawp_action_manage',
		'maintenance' => 'jagawp_action_maintenance',
		'cleanup' => 'jagawp_action_cleanup',
		'users' => 'jagawp_action_users',
		'user_add' => 'jagawp_action_user_add',
		'user_role' => 'jagawp_action_user_role',
		'user_delete' => 'jagawp_action_user_delete',
		'posts' => 'jagawp_action_posts',
		'post_terms' => 'jagawp_action_post_terms',
		'post_change' => 'jagawp_action_post_change',
		'article_options' => 'jagawp_action_article_options',
		'article_create' => 'jagawp_action_article_create',
		'article_find' => 'jagawp_action_article_find',
		'backup_step' => 'jagawp_action_backup_step',
		'restore_step' => 'jagawp_action_restore_step',
	];
}

function jagawp_refuse(string $reason): void
{
	wp_send_json(['ok' => false, 'error' => 'refused', 'reason' => $reason], 403);
}

/** An accepted command that could not be done, for a known reason (`code`) and WordPress's own words (`message`). */
final class Jagawp_Failure extends Exception
{
	public function __construct(public readonly string $code_name, string $message = '')
	{
		parent::__construct($message);
	}
}

/**
 * Ends an action with a known failure, such as `not_admin` or `file_mods`, which the dashboard turns into a message.
 * Answered as 422 `{ok: false, error: 'failed', code, message}`, never mistaken for a refusal (403) or a success.
 */
function jagawp_fail(string $code, string $message = ''): never
{
	throw new Jagawp_Failure($code, $message);
}

function jagawp_handle_command(): void
{
	nocache_headers();
	$now = time();
	$actions = jagawp_actions();
	[$command, $reason] = jagawp_check_command(
		jagawp_connection(),
		isset($_POST['payload']) ? wp_unslash($_POST['payload']) : null,
		isset($_POST['sig']) ? wp_unslash($_POST['sig']) : null,
		array_keys($actions),
		$now,
	);
	if ($command === null) {
		jagawp_refuse($reason);
	}
	if (!jagawp_claim_id($command['id'], $command['exp'], $now)) {
		jagawp_refuse('replay');
	}
	// Upgraders and plugins may print while an action runs; only the JSON answer may leave.
	$level = ob_get_level();
	ob_start();
	try {
		$answer = ['ok' => true] + call_user_func($actions[$command['action']], $command['args']);
		$status = 200;
	} catch (Jagawp_Failure $failure) {
		$answer = ['ok' => false, 'error' => 'failed', 'code' => $failure->code_name, 'message' => mb_substr($failure->getMessage(), 0, 500)];
		$status = 422;
	}
	while (ob_get_level() > $level) {
		ob_end_clean();
	}
	wp_send_json($answer, $status);
}

function jagawp_action_ping(array $args): array
{
	global $wp_version, $wpdb;
	return [
		'wp' => $wp_version,
		'php' => PHP_VERSION,
		'db' => $wpdb->db_server_info(),
		'connector' => JAGAWP_VERSION,
		'multisite' => is_multisite(),
	];
}

/**
 * What the dashboard keeps of the site (one snapshot): versions, plugins and themes with the updates WordPress knows
 * of (and where wordpress.org hosts them: `origin`), core and translation updates, administrators, whether files
 * may change, and the maintenance mode switch. `refresh` asks wordpress.org and premium updaters again, as "Periksa lagi" on Dasbor > Pembaruan does; it
 * rewrites only WordPress's update caches.
 */
function jagawp_action_state(array $args): array
{
	global $wp_version, $wpdb;
	require_once ABSPATH . 'wp-admin/includes/plugin.php';
	require_once ABSPATH . 'wp-admin/includes/theme.php';
	require_once ABSPATH . 'wp-admin/includes/update.php';
	if (!empty($args['refresh'])) {
		wp_clean_plugins_cache();
		delete_site_transient('update_themes');
		delete_site_transient('update_core');
		wp_update_plugins();
		wp_update_themes();
		wp_version_check([], true);
	}

	$updates = get_site_transient('update_plugins');
	// What WordPress knows of each plugin: an offer in `response`, or the entry that says it is current in `no_update`.
	$known = (array) ($updates->response ?? []) + (array) ($updates->no_update ?? []);
	$plugins = [];
	foreach (get_plugins() as $file => $data) {
		$update = $updates->response[$file] ?? null;
		$plugins[] = [
			'file' => $file,
			'slug' => jagawp_plugin_slug($file, $known[$file] ?? null),
			'name' => wp_strip_all_tags($data['Name']),
			'version' => (string) $data['Version'],
			'active' => is_plugin_active($file),
			'update' => $update ? (string) $update->new_version : null,
			'package' => $update ? !empty($update->package) : null,
			'origin' => jagawp_plugin_origin($known[$file] ?? null),
		];
	}

	$updates = get_site_transient('update_themes');
	$known = (array) ($updates->response ?? []) + (array) ($updates->no_update ?? []);
	$current = get_stylesheet();
	$themes = [];
	foreach (wp_get_themes() as $stylesheet => $theme) {
		$update = $updates->response[$stylesheet] ?? null;
		$themes[] = [
			'file' => $stylesheet,
			'slug' => $stylesheet,
			'name' => wp_strip_all_tags($theme->get('Name')),
			'version' => (string) $theme->get('Version'),
			'active' => $stylesheet === $current,
			'update' => $update ? (string) $update['new_version'] : null,
			'package' => $update ? !empty($update['package']) : null,
			'origin' => jagawp_theme_origin($known[$stylesheet] ?? null),
			// A child theme's parent, which cannot be deleted while the child is active.
			'parent' => $theme->get_template() !== $stylesheet ? $theme->get_template() : null,
		];
	}

	$core = null;
	foreach (get_core_updates() ?: [] as $offer) {
		if (($offer->response ?? '') === 'upgrade' && version_compare((string) $offer->current, $wp_version, '>')) {
			$core = (string) $offer->current;
			break;
		}
	}

	return [
		'wp' => $wp_version,
		'php' => PHP_VERSION,
		'db' => $wpdb->db_server_info(),
		'connector' => JAGAWP_VERSION,
		// Answers `update` with kind `connector` (0.2.0 and later).
		'self_update' => true,
		// Answers `backup_step` (0.4.0 and later).
		'backup' => 1,
		'file_mods' => wp_is_file_mod_allowed('jagawp'),
		'plugins' => $plugins,
		'themes' => $themes,
		'core' => $core,
		'translations' => count(wp_get_translation_updates()),
		'admins' => jagawp_admin_logins(),
		'maintenance' => jagawp_maintenance(),
	];
}

/**
 * A plugin's slug: the one wordpress.org knows it by when WordPress's own update data says it hosts the plugin (a plugin
 * of one file has no folder to name it: `hello.php` is `hello-dolly` there), else the name of its folder or file.
 */
function jagawp_plugin_slug(string $file, mixed $offer): string
{
	if (jagawp_plugin_origin($offer) === 'wporg' && is_string($offer->slug ?? null) && preg_match('/\A[a-z0-9][a-z0-9_-]{0,99}\z/', $offer->slug)) {
		return $offer->slug;
	}
	return str_contains($file, '/') ? dirname($file) : basename($file, '.php');
}

/** `wporg` when WordPress's own update data lists the plugin as hosted on wordpress.org (its `id` is `w.org/plugins/<slug>`). */
function jagawp_plugin_origin(mixed $offer): ?string
{
	return is_object($offer) && is_string($offer->id ?? null) && str_starts_with($offer->id, 'w.org/plugins/') ? 'wporg' : null;
}

/** The same for a theme. Its entry has no `id`, only the address wordpress.org gives it. */
function jagawp_theme_origin(mixed $offer): ?string
{
	return is_array($offer) && is_string($offer['url'] ?? null) && str_starts_with($offer['url'], 'https://wordpress.org/themes/') ? 'wporg' : null;
}

/**
 * The dashboard removed this site: drop its key, so no command is accepted until a new connection code. Maintenance mode
 * goes with it: nothing would be left to turn it off but WP Admin.
 */
function jagawp_action_forget(array $args): array
{
	delete_option(JAGAWP_OPTION);
	delete_option(JAGAWP_MAINTENANCE_OPTION);
	return [];
}
