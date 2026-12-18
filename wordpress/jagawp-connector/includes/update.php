<?php
// Updates (SPEC section 7): one plugin, one theme, all translations, or core, through WordPress's own upgraders, as
// Dasbor > Pembaruan does, and the connector itself (SPEC section 10). Known refusals answer `jagawp_fail(code)`; any
// other failure carries WordPress's message.

if (!defined('ABSPATH')) {
	exit;
}

/**
 * Signed `update` command: `{kind, file}` → `{version}` (the version now installed; null for translations). For the
 * connector, `{kind: 'connector', version, sha256}` instead of `file`.
 */
function jagawp_action_update(array $args): array
{
	$kind = $args['kind'] ?? null;
	$file = is_string($args['file'] ?? null) ? $args['file'] : '';
	if (!in_array($kind, ['plugin', 'theme', 'translation', 'core', 'connector'], true)) {
		jagawp_fail('no_update');
	}
	if (!wp_is_file_mod_allowed('jagawp_update')) {
		jagawp_fail('file_mods');
	}
	require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';
	require_once ABSPATH . 'wp-admin/includes/update.php';
	$skin = new WP_Ajax_Upgrader_Skin();
	return match ($kind) {
		'plugin' => jagawp_update_plugin($file, $skin),
		'theme' => jagawp_update_theme($file, $skin),
		'translation' => jagawp_update_translations($skin),
		'core' => jagawp_update_core($skin),
		'connector' => jagawp_update_connector($args, $skin),
	};
}

/**
 * The update WordPress offers for an item. A previous update clears WordPress's update cache, so a missing offer is
 * looked for once more (premium updaters add theirs then too).
 */
function jagawp_offer(string $transient, string $key, callable $refresh): mixed
{
	$offer = get_site_transient($transient)->response[$key] ?? null;
	if ($offer === null) {
		$refresh();
		$offer = get_site_transient($transient)->response[$key] ?? null;
	}
	if ($offer === null) {
		jagawp_fail('no_update');
	}
	if (empty(is_array($offer) ? $offer['package'] ?? null : $offer->package ?? null)) {
		jagawp_fail('no_package');
	}
	return $offer;
}

/**
 * Fails with the upgrader's error, if there was one. `$result` is one item's result, or the whole run's. An update fails
 * as `update_failed`; an installation (manage.php) as `manage_failed`, and `$unfinished` says so in its own words when
 * the upgrader gave no reason.
 */
function jagawp_check_upgrade(mixed $result, WP_Ajax_Upgrader_Skin $skin, string $code = 'update_failed', string $unfinished = 'WordPress tidak menyelesaikan pembaruan.'): void
{
	$error = is_wp_error($result) ? $result : ($skin->get_errors()->has_errors() ? $skin->get_errors() : null);
	if ($error === null && ($result === false || $result === null)) {
		$error = new WP_Error('failed', $unfinished);
	}
	if ($error === null) {
		return;
	}
	if (in_array($error->get_error_code(), ['fs_unavailable', 'fs_error', 'fs_no_root_dir', 'fs_no_content_dir', 'fs_no_plugins_dir', 'fs_no_themes_dir'], true)) {
		jagawp_fail('credentials');
	}
	jagawp_fail($code, jagawp_error_text($error));
}

function jagawp_update_plugin(string $file, WP_Ajax_Upgrader_Skin $skin): array
{
	jagawp_offer('update_plugins', $file, 'wp_update_plugins');
	// bulk_upgrade, as Dasbor > Pembaruan's AJAX: unlike upgrade(), it does not deactivate the plugin first.
	$result = (new Plugin_Upgrader($skin))->bulk_upgrade([$file]);
	jagawp_check_upgrade(is_array($result) ? ($result[$file] ?? null) : $result, $skin);
	wp_clean_plugins_cache(false);
	return ['version' => (string) get_plugin_data(WP_PLUGIN_DIR . '/' . $file, false, false)['Version']];
}

function jagawp_update_theme(string $stylesheet, WP_Ajax_Upgrader_Skin $skin): array
{
	jagawp_offer('update_themes', $stylesheet, 'wp_update_themes');
	$result = (new Theme_Upgrader($skin))->bulk_upgrade([$stylesheet]);
	jagawp_check_upgrade(is_array($result) ? ($result[$stylesheet] ?? null) : $result, $skin);
	wp_clean_themes_cache(false);
	return ['version' => (string) wp_get_theme($stylesheet)->get('Version')];
}

function jagawp_update_translations(WP_Ajax_Upgrader_Skin $skin): array
{
	$updates = wp_get_translation_updates();
	if (!$updates) {
		// Another update cleared WordPress's update caches, where the translation offers live.
		wp_version_check();
		wp_update_plugins();
		wp_update_themes();
		$updates = wp_get_translation_updates();
	}
	if (!$updates) {
		jagawp_fail('no_update');
	}
	$result = (new Language_Pack_Upgrader($skin))->bulk_upgrade($updates);
	jagawp_check_upgrade(is_array($result) && in_array(false, $result, true) ? false : $result, $skin);
	return ['version' => null];
}

function jagawp_update_core(WP_Ajax_Upgrader_Skin $skin): array
{
	$offer = null;
	foreach (get_core_updates() ?: [] as $candidate) {
		// A cached offer can outlive the update it offered: only a newer version counts.
		if (($candidate->response ?? '') === 'upgrade' && version_compare((string) $candidate->current, $GLOBALS['wp_version'], '>')) {
			$offer = $candidate;
			break;
		}
	}
	if ($offer === null) {
		jagawp_fail('no_update');
	}
	// As Dasbor > Pembaruan: relaxed file ownership only when the offer adds no new files.
	$relaxed = isset($offer->new_files) && !$offer->new_files;
	$result = (new Core_Upgrader($skin))->upgrade($offer, ['allow_relaxed_file_ownership' => $relaxed]);
	jagawp_check_upgrade($result, $skin);
	return ['version' => (string) $result];
}

/**
 * Installs the dashboard's own connector over this one. The address is never part of the command: the zip comes from
 * the dashboard this site is connected to, without redirects, and is installed only when its SHA-256 is the one the
 * signed command carries (TC-32). The plugin stays active, since its folder does not change.
 */
function jagawp_update_connector(array $args, WP_Ajax_Upgrader_Skin $skin): array
{
	$version = is_string($args['version'] ?? null) ? $args['version'] : '';
	$hash = is_string($args['sha256'] ?? null) ? strtolower($args['sha256']) : '';
	if (!preg_match('/^[0-9a-f]{64}$/', $hash) || !preg_match('/^[0-9A-Za-z.\-]{1,40}$/', $version)) {
		jagawp_fail('no_update');
	}
	if (!version_compare($version, JAGAWP_VERSION, '>')) {
		jagawp_fail('no_update');
	}
	// Installing a zip of folder jagawp-connector/ over a copy in another folder would leave two connectors.
	$main = 'jagawp-connector/jagawp-connector.php';
	if (plugin_basename(JAGAWP_FILE) !== $main) {
		jagawp_fail('connector_folder');
	}

	$zip = wp_tempnam('jagawp-connector.zip');
	try {
		$response = wp_remote_get(jagawp_connection()['dashboard'] . '/connector/jagawp-connector.zip', [
			'timeout' => 60,
			'redirection' => 0,
			'stream' => true,
			'filename' => $zip,
		]);
		if (is_wp_error($response) || wp_remote_retrieve_response_code($response) !== 200) {
			$problem = is_wp_error($response) ? $response->get_error_message() : 'HTTP ' . wp_remote_retrieve_response_code($response);
			jagawp_fail('update_failed', 'Zip connector tidak bisa diunduh dari dashboard (' . $problem . ').');
		}
		if (!hash_equals($hash, (string) hash_file('sha256', $zip))) {
			jagawp_fail('checksum');
		}
		require_once ABSPATH . 'wp-admin/includes/plugin.php';
		$result = (new Plugin_Upgrader($skin))->install($zip, ['overwrite_package' => true]);
		jagawp_check_upgrade($result, $skin);
	} finally {
		wp_delete_file($zip);
	}
	wp_clean_plugins_cache(false);
	// This request still runs the old code: the version comes from the new file.
	return ['version' => (string) get_plugin_data(WP_PLUGIN_DIR . '/' . $main, false, false)['Version']];
}
