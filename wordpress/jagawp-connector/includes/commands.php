<?php
// Signed commands from the dashboard, through admin-ajax.php so WordPress loads as in its admin (premium plugins
// register their updaters there). A fixed list of actions: none runs code or writes an arbitrary file.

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
		'forget' => 'jagawp_action_forget',
	];
}

function jagawp_refuse(string $reason): void
{
	wp_send_json(['ok' => false, 'error' => 'refused', 'reason' => $reason], 403);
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
	wp_send_json(['ok' => true] + call_user_func($actions[$command['action']], $command['args']));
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

/** The dashboard removed this site: drop its key, so no command is accepted until a new connection code. */
function jagawp_action_forget(array $args): array
{
	delete_option(JAGAWP_OPTION);
	return [];
}
