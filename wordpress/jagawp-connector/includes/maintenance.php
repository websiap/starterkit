<?php
// Maintenance mode (SPEC section 10): while it is on, a visitor gets a page with a title and a message and the status 503,
// and an administrator who is signed in sees the site. Only the pages of the site are held back (`template_redirect`):
// wp-login.php, wp-admin, admin-ajax.php (which carries the dashboard's commands), the REST API, and cron work as before.

if (!defined('ABSPATH')) {
	exit;
}

const JAGAWP_MAINTENANCE_OPTION = 'jagawp_maintenance';
const JAGAWP_MAINTENANCE_TITLE = 'Sedang dalam pemeliharaan';
const JAGAWP_MAINTENANCE_MESSAGE = 'Situs sedang dalam pemeliharaan. Silakan kembali beberapa saat lagi.';

add_action('template_redirect', 'jagawp_maintenance_serve', 0);

/** The switch as stored, complete: `on`, `title`, `message` (the defaults for what was never set). */
function jagawp_maintenance(): array
{
	$stored = get_option(JAGAWP_MAINTENANCE_OPTION);
	$stored = is_array($stored) ? $stored : [];
	$text = static fn (string $key, string $default): string => is_string($stored[$key] ?? null) && $stored[$key] !== '' ? $stored[$key] : $default;
	return [
		'on' => ($stored['on'] ?? false) === true,
		'title' => $text('title', JAGAWP_MAINTENANCE_TITLE),
		'message' => $text('message', JAGAWP_MAINTENANCE_MESSAGE),
	];
}

/**
 * Signed `maintenance` command → the switch as stored. `{on, title, message}`: a title of 1 to 100 characters and a message of
 * 1 to 500, plain text (tags are removed, line breaks in the message stay). The title and message are kept while it is off.
 */
function jagawp_action_maintenance(array $args): array
{
	$on = $args['on'] ?? null;
	$title = is_string($args['title'] ?? null) ? trim(sanitize_text_field($args['title'])) : '';
	$message = is_string($args['message'] ?? null) ? trim(sanitize_textarea_field($args['message'])) : '';
	if (!is_bool($on) || $title === '' || mb_strlen($title) > 100 || $message === '' || mb_strlen($message) > 500) {
		jagawp_fail('bad_command');
	}
	update_option(JAGAWP_MAINTENANCE_OPTION, ['on' => $on, 'title' => $title, 'message' => $message]);
	return jagawp_maintenance();
}

/** Turns it off and keeps the words, as the command does. */
function jagawp_maintenance_off(): void
{
	update_option(JAGAWP_MAINTENANCE_OPTION, ['on' => false] + jagawp_maintenance());
}

/**
 * The page a visitor gets while it is on. 503 with `Retry-After` tells search engines to come back, not to drop the site;
 * `X-Jagawp-Maintenance` tells the dashboard's own uptime check that this is not an outage.
 */
function jagawp_maintenance_serve(): void
{
	$maintenance = jagawp_maintenance();
	if (!$maintenance['on'] || current_user_can('manage_options')) {
		return;
	}
	nocache_headers();
	status_header(503);
	header('Retry-After: 3600');
	header('X-Jagawp-Maintenance: 1');
	header('X-Robots-Tag: noindex, nofollow');
	header('Content-Type: text/html; charset=' . get_option('blog_charset'));
	echo jagawp_maintenance_page($maintenance['title'], $maintenance['message']);
	exit;
}

function jagawp_maintenance_page(string $title, string $message): string
{
	$style = 'html{color-scheme:light dark}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;'
		. 'font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f6f7f7;color:#1d2327}'
		. 'main{max-width:34rem;padding:2rem;text-align:center}h1{font-size:1.6rem;margin:0 0 .75rem}p{margin:0}'
		. '@media(prefers-color-scheme:dark){body{background:#1d2327;color:#f0f0f1}}';
	return '<!DOCTYPE html><html lang="' . esc_attr(get_bloginfo('language')) . '"><head><meta charset="' . esc_attr(get_option('blog_charset')) . '">'
		. '<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">'
		. '<title>' . esc_html($title) . '</title><style>' . $style . '</style></head><body><main><h1>' . esc_html($title) . '</h1>'
		. '<p>' . nl2br(esc_html($message)) . '</p></main></body></html>';
}
