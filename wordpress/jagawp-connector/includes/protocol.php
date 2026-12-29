<?php
// The connection code, the connection kept on this site, and the check of a signed command.

if (!defined('ABSPATH')) {
	exit;
}

const JAGAWP_PROTOCOL = 1;

/** The connection, or null: ['dashboard' => url, 'site' => int, 'key' => base64, 'user' => login, 'connected_at' => ISO]. */
function jagawp_connection(): ?array
{
	$config = get_option(JAGAWP_OPTION);
	return is_array($config) && !empty($config['site']) && !empty($config['key']) ? $config : null;
}

/** Decodes a base64 Ed25519 public key; null unless it is 32 bytes. */
function jagawp_public_key(string $text): ?string
{
	$key = base64_decode($text, true);
	return is_string($key) && strlen($key) === SODIUM_CRYPTO_SIGN_PUBLICKEYBYTES ? $key : null;
}

/**
 * Reads a connection code ("jagawp1." + base64url JSON). Returns null when anything is missing or malformed. The
 * dashboard address must be https, except on a site whose environment type is "local" (development).
 */
function jagawp_parse_code(string $text): ?array
{
	$text = trim($text);
	if (!str_starts_with($text, 'jagawp1.') || strlen($text) > 4096) {
		return null;
	}
	$json = base64_decode(strtr(substr($text, 8), '-_', '+/'), true);
	$data = is_string($json) ? json_decode($json, true) : null;
	if (!is_array($data) || ($data['v'] ?? null) !== JAGAWP_PROTOCOL) {
		return null;
	}
	$dashboard = is_string($data['d'] ?? null) ? untrailingslashit($data['d']) : '';
	$scheme = wp_parse_url($dashboard, PHP_URL_SCHEME);
	$host = wp_parse_url($dashboard, PHP_URL_HOST);
	$allowed = $scheme === 'https' || ($scheme === 'http' && wp_get_environment_type() === 'local');
	if (!$allowed || !$host || wp_parse_url($dashboard, PHP_URL_USER) !== null) {
		return null;
	}
	$site = $data['s'] ?? null;
	$key = is_string($data['k'] ?? null) ? $data['k'] : '';
	$token = $data['t'] ?? null;
	if (!is_int($site) || $site < 1 || jagawp_public_key($key) === null || !is_string($token) || !preg_match('/^[a-f0-9]{64}$/', $token)) {
		return null;
	}
	return ['dashboard' => $dashboard, 'site' => $site, 'key' => $key, 'token' => $token];
}

/** True when `sig` (base64) is the Ed25519 signature of `payload` by `key` (base64). WordPress bundles sodium_compat. */
function jagawp_verify(string $payload, string $sig, string $key): bool
{
	$signature = base64_decode($sig, true);
	$public_key = jagawp_public_key($key);
	if (!is_string($signature) || strlen($signature) !== SODIUM_CRYPTO_SIGN_BYTES || $public_key === null) {
		return false;
	}
	try {
		return sodium_crypto_sign_verify_detached($signature, $payload, $public_key);
	} catch (Throwable $e) {
		return false;
	}
}

/**
 * Checks a signed command against the connection and returns it, or the reason it is refused: `not_connected`,
 * `malformed`, `signature`, `site`, `expired`, `action`. The reasons hold nothing secret; they let the dashboard say
 * why a site refused (a wrong clock shows as `expired`). A repeated id is checked when the command is used.
 *
 * @return array{0: ?array, 1: ?string} [command, null] or [null, reason]
 */
function jagawp_check_command(?array $connection, mixed $payload, mixed $sig, array $actions, int $now): array
{
	if ($connection === null) {
		return [null, 'not_connected'];
	}
	if (!is_string($payload) || $payload === '' || strlen($payload) > 65536 || !is_string($sig)) {
		return [null, 'malformed'];
	}
	if (!jagawp_verify($payload, $sig, $connection['key'])) {
		return [null, 'signature'];
	}
	$command = json_decode($payload, true);
	if (!is_array($command) || ($command['v'] ?? null) !== JAGAWP_PROTOCOL || !is_string($command['id'] ?? null)
		|| !preg_match('/^[a-f0-9]{32}$/', $command['id']) || !is_array($command['args'] ?? null)) {
		return [null, 'malformed'];
	}
	if (($command['site'] ?? null) !== (int) $connection['site']) {
		return [null, 'site'];
	}
	$exp = $command['exp'] ?? 0;
	if (!is_int($exp) || $exp < $now || $exp > $now + 600) {
		return [null, 'expired'];
	}
	if (!in_array($command['action'] ?? null, $actions, true)) {
		return [null, 'action'];
	}
	return [$command, null];
}

/** Creates the table of used command ids. Runs on activation, and again if the table is missing. */
function jagawp_install(): void
{
	global $wpdb;
	require_once ABSPATH . 'wp-admin/includes/upgrade.php';
	$table = $wpdb->prefix . 'jagawp_seen';
	dbDelta("CREATE TABLE {$table} (
  id char(32) NOT NULL,
  exp int(10) unsigned NOT NULL,
  PRIMARY KEY  (id),
  KEY exp (exp)
) {$wpdb->get_charset_collate()};");
	update_option(JAGAWP_DB_OPTION, JAGAWP_DB_VERSION, false);
}

/**
 * Records a command id. False when it was used before. The primary key makes this one atomic insert, so two requests
 * that carry the same id cannot both pass. Ids are kept until their command has expired.
 */
function jagawp_claim_id(string $id, int $exp, int $now): bool
{
	global $wpdb;
	$table = $wpdb->prefix . 'jagawp_seen';
	if ((int) get_option(JAGAWP_DB_OPTION) !== JAGAWP_DB_VERSION) {
		jagawp_install();
	}
	$wpdb->query($wpdb->prepare("DELETE FROM {$table} WHERE exp < %d", $now));
	$insert = $wpdb->prepare("INSERT IGNORE INTO {$table} (id, exp) VALUES (%s, %d)", $id, $exp);
	$inserted = $wpdb->query($insert);
	if ($inserted === false) {
		// The table went missing (restored database, manual cleanup): make it and try once more.
		jagawp_install();
		$inserted = $wpdb->query($insert);
	}
	return $inserted === 1;
}
