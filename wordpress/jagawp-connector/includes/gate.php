<?php
// Lets the restore's own next step past WordPress's maintenance file. `.maintenance` (written by includes/restore.php) loads
// this before the database, the plugins, and the theme, so only PHP, sodium, and WordPress's hooks are there.

if (!defined('ABSPATH')) {
	exit;
}

require_once __DIR__ . '/protocol.php';

/**
 * Whether this request is a `restore_step` to admin-ajax.php, signed by the dashboard this site is connected to: the same
 * check as jagawp_handle_command, which runs again afterwards and refuses a repeated id. Everything else, other signed
 * commands included, keeps meeting maintenance.
 *
 * A request let through loads the connector alone (`plugin`), without the other plugins and the theme: their files may be
 * half restored, and old code must not start changing the new database.
 *
 * @param array{site: int, key: string, plugin: string} $connection
 */
function jagawp_restore_gate(array $connection): bool
{
	if (!defined('DOING_AJAX') || !DOING_AJAX || ($_REQUEST['action'] ?? null) !== 'jagawp') {
		return false;
	}
	[$command] = jagawp_check_command($connection, $_POST['payload'] ?? null, $_POST['sig'] ?? null, ['restore_step'], time());
	if ($command === null) {
		return false;
	}
	add_filter('option_active_plugins', static fn (): array => [$connection['plugin']]);
	// WordPress includes functions.php of these folders; this one has none.
	add_filter('stylesheet_directory', static fn (): string => __DIR__);
	add_filter('template_directory', static fn (): string => __DIR__);
	return true;
}
