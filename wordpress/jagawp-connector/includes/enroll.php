<?php
// Enrolment: an administrator pastes the connection code; the connector sends the one-time token and this site's
// addresses to the dashboard, and keeps the public key only once the dashboard accepts. On a reconnection the old key
// stays in use until then, and stops working after.

if (!defined('ABSPATH')) {
	exit;
}

/** @return true|WP_Error */
function jagawp_enroll(string $code_text, WP_User $user)
{
	if (is_multisite()) {
		return new WP_Error('jagawp_multisite', 'Jagawp tidak mendukung WordPress multisite.');
	}
	if (!user_can($user, 'manage_options')) {
		return new WP_Error('jagawp_forbidden', 'Hanya administrator yang bisa menghubungkan situs.');
	}
	$code = jagawp_parse_code($code_text);
	if ($code === null) {
		return new WP_Error('jagawp_code', 'Kode koneksi tidak valid. Salin ulang kode dari dashboard.');
	}

	global $wp_version;
	$response = wp_remote_post($code['dashboard'] . '/api/connector/enroll', [
		'timeout' => 20,
		'redirection' => 0,
		'headers' => ['Content-Type' => 'application/json', 'Accept' => 'application/json'],
		'user-agent' => 'JagawpConnector/' . JAGAWP_VERSION,
		'body' => wp_json_encode([
			'token' => $code['token'],
			'site' => $code['site'],
			'home_url' => home_url(),
			'ajax_url' => admin_url('admin-ajax.php'),
			'user' => $user->user_login,
			'wp' => $wp_version,
			'php' => PHP_VERSION,
			'connector' => JAGAWP_VERSION,
		]),
	]);
	if (is_wp_error($response)) {
		return new WP_Error('jagawp_unreachable', sprintf('Dashboard tidak bisa dihubungi: %s', $response->get_error_message()));
	}
	$status = wp_remote_retrieve_response_code($response);
	if ($status !== 200) {
		$body = json_decode(wp_remote_retrieve_body($response), true);
		$message = is_array($body) && is_string($body['error'] ?? null) ? $body['error'] : sprintf('Dashboard menolak koneksi (HTTP %d).', $status);
		return new WP_Error('jagawp_refused', $message);
	}

	update_option(JAGAWP_OPTION, [
		'dashboard' => $code['dashboard'],
		'site' => $code['site'],
		'key' => $code['key'],
		'user' => $user->user_login,
		'connected_at' => gmdate('c'),
	], false);
	jagawp_install();
	return true;
}
