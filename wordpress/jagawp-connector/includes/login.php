<?php
// One-click login (SPEC section 6). The signed `login` command makes a one-time token for an administrator; the
// dashboard opens admin-ajax.php?action=jagawp_login&token=... in the browser within 60 seconds. The token is kept
// only as its hash, works once, and the browser lands on the clean wp-admin address.

if (!defined('ABSPATH')) {
	exit;
}

const JAGAWP_LOGIN_TTL = 60;

add_action('wp_ajax_nopriv_jagawp_login', 'jagawp_handle_login');
add_action('wp_ajax_jagawp_login', 'jagawp_handle_login');

/** The user, when it exists and has the administrator role (the snapshot's `admins` lists the same users). */
function jagawp_login_admin(string $login): ?WP_User
{
	$user = $login === '' ? false : get_user_by('login', $login);
	if (!$user instanceof WP_User) {
		return null;
	}
	return in_array('administrator', (array) $user->roles, true) ? $user : null;
}

/** Signed `login` command: `{user}` → `{token}`, or the failure `not_admin`. */
function jagawp_action_login(array $args): array
{
	$user = jagawp_login_admin(is_string($args['user'] ?? null) ? $args['user'] : '');
	if ($user === null) {
		jagawp_fail('not_admin');
	}
	$token = bin2hex(random_bytes(32));
	set_transient('jagawp_login_' . hash('sha256', $token), ['user' => $user->ID, 'exp' => time() + JAGAWP_LOGIN_TTL], JAGAWP_LOGIN_TTL);
	return ['token' => $token];
}

function jagawp_login_refused(): void
{
	// admin-ajax.php would print the bare text; the browser shows this page to a person.
	add_filter('wp_die_ajax_handler', fn() => '_default_wp_die_handler');
	wp_die(
		'Tautan login ini tidak berlaku lagi. Buka WP Admin dari dashboard Jagawp sekali lagi.',
		'Tautan login tidak berlaku',
		['response' => 403, 'link_url' => wp_login_url(), 'link_text' => 'Masuk biasa'],
	);
}

/**
 * Uses a login token: once (claimed in the table of used command ids, one atomic insert), within its 60 seconds,
 * while the site is still connected and the user still an administrator. Then signs the user in and redirects.
 */
function jagawp_handle_login(): void
{
	nocache_headers();
	header('Referrer-Policy: no-referrer');
	$token = isset($_GET['token']) ? wp_unslash($_GET['token']) : '';
	if (!is_string($token) || !preg_match('/^[a-f0-9]{64}$/', $token) || jagawp_connection() === null) {
		jagawp_login_refused();
	}
	$hash = hash('sha256', $token);
	$entry = get_transient('jagawp_login_' . $hash);
	delete_transient('jagawp_login_' . $hash);
	$now = time();
	if (!is_array($entry) || (int) ($entry['exp'] ?? 0) < $now || !jagawp_claim_id(substr($hash, 0, 32), (int) $entry['exp'], $now)) {
		jagawp_login_refused();
	}
	$user = get_user_by('id', (int) $entry['user']);
	$user = $user instanceof WP_User ? jagawp_login_admin($user->user_login) : null;
	if ($user === null) {
		jagawp_login_refused();
	}
	wp_clear_auth_cookie();
	wp_set_current_user($user->ID);
	wp_set_auth_cookie($user->ID, false, is_ssl());
	do_action('wp_login', $user->user_login, $user);
	wp_safe_redirect(admin_url());
	exit;
}
