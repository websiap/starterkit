<?php
/**
 * Plugin Name: Jagawp Proof
 * Description: Phase 0 throwaway: checks that a command signed by the Jagawp dashboard (Ed25519, WebCrypto) verifies here. Delete after the proof.
 * Version: 0.0.1
 * Requires at least: 6.4
 * Requires PHP: 8.3
 * License: GPLv2 or later
 *
 * Not the connector: no enrolment, and only two read-only actions (`ping`, `state`). Deactivate and delete it after the test.
 */

if (!defined('ABSPATH')) {
	exit;
}

const JAGAWP_PROOF_OPTION = 'jagawp_proof';
const JAGAWP_PROOF_SEEN = 'jagawp_proof_seen';
const JAGAWP_PROOF_VERSION = 1;

// Commands arrive through admin-ajax.php, so WordPress loads as in its admin (premium updaters hook in there).
add_action('wp_ajax_nopriv_jagawp', 'jagawp_proof_handle');
add_action('wp_ajax_jagawp', 'jagawp_proof_handle');

function jagawp_proof_refuse($reason)
{
	// One answer for every refusal reason a caller could probe; the reason is only for the proof's output.
	wp_send_json(['ok' => false, 'error' => 'refused', 'reason' => $reason], 403);
}

function jagawp_proof_handle()
{
	$config = get_option(JAGAWP_PROOF_OPTION);
	if (!is_array($config) || empty($config['site']) || empty($config['key'])) {
		jagawp_proof_refuse('not configured');
	}

	$payload = isset($_POST['payload']) ? wp_unslash($_POST['payload']) : '';
	$signature = isset($_POST['sig']) ? base64_decode(wp_unslash($_POST['sig']), true) : false;
	$public_key = base64_decode($config['key'], true);
	if (!is_string($payload) || $payload === '' || strlen($payload) > 65536 || $signature === false || strlen($signature) !== 64 || $public_key === false || strlen($public_key) !== 32) {
		jagawp_proof_refuse('malformed');
	}
	// WordPress 5.2+ bundles sodium_compat, so this works without the sodium extension too.
	if (!sodium_crypto_sign_verify_detached($signature, $payload, $public_key)) {
		jagawp_proof_refuse('bad signature');
	}

	$command = json_decode($payload, true);
	$now = time();
	if (!is_array($command) || ($command['v'] ?? null) !== JAGAWP_PROOF_VERSION) {
		jagawp_proof_refuse('bad version');
	}
	if (!hash_equals((string) $config['site'], (string) ($command['site'] ?? ''))) {
		jagawp_proof_refuse('other site');
	}
	$exp = $command['exp'] ?? 0;
	if (!is_int($exp) || $exp < $now || $exp > $now + 600) {
		jagawp_proof_refuse('expired');
	}
	$id = $command['id'] ?? '';
	if (!is_string($id) || !preg_match('/^[a-f0-9]{32}$/', $id)) {
		jagawp_proof_refuse('bad id');
	}
	$seen = get_option(JAGAWP_PROOF_SEEN, []);
	$seen = array_filter(is_array($seen) ? $seen : [], function ($until) use ($now) {
		return $until >= $now;
	});
	if (isset($seen[$id])) {
		jagawp_proof_refuse('repeated id');
	}
	$seen[$id] = $exp;
	update_option(JAGAWP_PROOF_SEEN, $seen, false);

	switch ($command['action'] ?? '') {
		case 'ping':
			global $wp_version;
			wp_send_json(['ok' => true, 'wp' => $wp_version, 'php' => PHP_VERSION, 'proof' => '0.0.1', 'sodium' => extension_loaded('sodium') ? 'ext' : 'compat']);
		case 'state':
			wp_send_json(['ok' => true, 'plugins' => jagawp_proof_plugins(!empty($command['args']['refresh']))]);
		default:
			jagawp_proof_refuse('unknown action');
	}
}

// Installed plugins and the updates WordPress knows of. `refresh` asks wordpress.org (and premium updaters) again,
// as "Periksa lagi" on Dashboard > Updates does: it rewrites only WordPress's update cache.
function jagawp_proof_plugins($refresh)
{
	require_once ABSPATH . 'wp-admin/includes/plugin.php';
	require_once ABSPATH . 'wp-admin/includes/update.php';
	if ($refresh) {
		wp_clean_plugins_cache();
		wp_update_plugins();
	}
	$updates = get_site_transient('update_plugins');
	$out = [];
	foreach (get_plugins() as $file => $data) {
		$update = isset($updates->response[$file]) ? $updates->response[$file] : null;
		$out[] = [
			'file' => $file,
			'name' => $data['Name'],
			'version' => $data['Version'],
			'active' => is_plugin_active($file),
			'update' => $update ? (string) $update->new_version : null,
			'package' => $update ? !empty($update->package) : null,
		];
	}
	return $out;
}

// Tools > Jagawp Proof: paste "<site id>:<public key>" from the proof script.
add_action('admin_menu', function () {
	add_management_page('Jagawp Proof', 'Jagawp Proof', 'manage_options', 'jagawp-proof', 'jagawp_proof_page');
});

function jagawp_proof_page()
{
	if (!current_user_can('manage_options')) {
		return;
	}
	if (isset($_POST['jagawp_proof_code']) && check_admin_referer('jagawp_proof')) {
		$parts = explode(':', trim(wp_unslash($_POST['jagawp_proof_code'])), 2);
		$key = isset($parts[1]) ? base64_decode($parts[1], true) : false;
		if (count($parts) === 2 && preg_match('/^[a-z0-9-]{1,64}$/', $parts[0]) && $key !== false && strlen($key) === 32) {
			update_option(JAGAWP_PROOF_OPTION, ['site' => $parts[0], 'key' => $parts[1]], false);
			echo '<div class="notice notice-success"><p>Kode disimpan.</p></div>';
		} else {
			echo '<div class="notice notice-error"><p>Kode tidak valid.</p></div>';
		}
	}
	$config = get_option(JAGAWP_PROOF_OPTION);
	?>
	<div class="wrap">
		<h1>Jagawp Proof</h1>
		<p>Plugin uji sementara. Hapus setelah pengujian selesai.</p>
		<p>Situs: <code><?php echo esc_html(is_array($config) ? $config['site'] : 'belum diatur'); ?></code></p>
		<form method="post">
			<?php wp_nonce_field('jagawp_proof'); ?>
			<p><input type="text" name="jagawp_proof_code" class="large-text code" placeholder="site-id:public-key" autocomplete="off"></p>
			<?php submit_button('Simpan kode'); ?>
		</form>
	</div>
	<?php
}

register_uninstall_hook(__FILE__, 'jagawp_proof_uninstall');
function jagawp_proof_uninstall()
{
	delete_option(JAGAWP_PROOF_OPTION);
	delete_option(JAGAWP_PROOF_SEEN);
}
