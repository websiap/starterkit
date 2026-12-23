<?php
// Posts and pages (SPEC section 14): list them and change title, slug, categories, status, and schedule, move them to the
// trash and back, and delete them from it. Everything is done as the dashboard's login user, asked of WordPress's own
// permissions first. The content of a post never changes here, although WordPress saves the whole post again each time.

if (!defined('ABSPATH')) {
	exit;
}

const JAGAWP_POST_TYPES = ['post', 'page'];
const JAGAWP_POST_STATUSES = ['publish', 'future', 'draft', 'pending', 'private'];
const JAGAWP_POSTS_PER_PAGE = 20;
const JAGAWP_POSTS_MAX_PAGE = 1000;
/** Seconds a post's editor lock holds, and how late a scheduled post or a WP-Cron task may be before it is called late. */
const JAGAWP_POST_LATE = 300;
const JAGAWP_CRON_LATE = 900;

/**
 * Makes the administrator a command names WordPress's current user, for this request only: no session and no cookie.
 * WordPress then attributes the change to them, and filters content by what they may write.
 */
function jagawp_act_as(array $args): WP_User
{
	$user = jagawp_login_admin(jagawp_string_arg($args, 'user', 60));
	if ($user === null) {
		jagawp_fail('not_admin');
	}
	return wp_set_current_user($user->ID);
}

/** Text WordPress stores with entities, as a person reads it. */
function jagawp_plain(string $text): string
{
	return trim(html_entity_decode(wp_strip_all_tags($text), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
}

/** A time on the site's clock, `2026-12-23 08:00:00` as `2026-12-23T08:00:00`. */
function jagawp_wall_time(string $date): string
{
	return str_replace(' ', 'T', $date);
}

/**
 * Signed `posts` command → `{posts, next, counts, timezone, now, trash_days, cron_late}`. `{user, type, status, category,
 * search, page}`, empty (0 for the category) meaning all; the trash is only listed when asked for. `next` says whether there is
 * another page: one row more than a page is read, instead of counting every match.
 */
function jagawp_action_posts(array $args): array
{
	jagawp_act_as($args);
	$type = jagawp_string_arg($args, 'type', 20, false);
	$status = jagawp_string_arg($args, 'status', 20, false);
	$search = trim(jagawp_string_arg($args, 'search', 100, false));
	$page = jagawp_int_arg($args, 'page', 1, JAGAWP_POSTS_MAX_PAGE, 1);
	$category = jagawp_int_arg($args, 'category', 0, PHP_INT_MAX, 0);
	if (($type !== '' && !in_array($type, JAGAWP_POST_TYPES, true)) || ($status !== '' && !in_array($status, [...JAGAWP_POST_STATUSES, 'trash'], true))) {
		jagawp_fail('bad_command');
	}
	$query = new WP_Query([
		'post_type' => $type === '' ? JAGAWP_POST_TYPES : $type,
		'post_status' => $status === '' ? JAGAWP_POST_STATUSES : $status,
		's' => $search,
		'search_columns' => ['post_title'],
		'cat' => $category ?: '',
		'orderby' => ['date' => 'DESC', 'ID' => 'DESC'],
		'posts_per_page' => JAGAWP_POSTS_PER_PAGE + 1,
		'offset' => ($page - 1) * JAGAWP_POSTS_PER_PAGE,
		'fields' => 'ids',
		'no_found_rows' => true,
		'ignore_sticky_posts' => true,
		// Neither a multilingual plugin nor another one narrows the list.
		'suppress_filters' => true,
		'lang' => '',
	]);
	$ids = array_map('intval', $query->posts);
	$next = count($ids) > JAGAWP_POSTS_PER_PAGE;
	$ids = array_slice($ids, 0, JAGAWP_POSTS_PER_PAGE);
	_prime_post_caches($ids);
	$posts = array_filter(array_map('get_post', $ids));
	cache_users(array_map(static fn (WP_Post $post): int => (int) $post->post_author, $posts));

	$counts = [];
	foreach (JAGAWP_POST_TYPES as $name) {
		$found = wp_count_posts($name);
		foreach ([...JAGAWP_POST_STATUSES, 'trash'] as $key) {
			$counts[$name][$key] = (int) ($found->$key ?? 0);
		}
	}
	return [
		'posts' => array_values(array_map('jagawp_post_row', $posts)),
		'next' => $next,
		'counts' => $counts,
		'timezone' => wp_timezone_string(),
		'now' => current_time('Y-m-d\TH:i:s'),
		'trash_days' => (int) EMPTY_TRASH_DAYS,
		'cron_late' => jagawp_cron_late(),
	];
}

/** Whether a WP-Cron task should have run a good while ago: scheduled posts would wait as long. */
function jagawp_cron_late(): bool
{
	$times = array_filter(array_keys(array_filter(_get_cron_array())), 'is_int');
	return $times && min($times) < time() - JAGAWP_CRON_LATE;
}

/** Signed `post_terms` command → `{categories: [{id, name, parent}]}`: at most 50 of the site's, by name; `{user, search}`. */
function jagawp_action_post_terms(array $args): array
{
	jagawp_act_as($args);
	$terms = get_terms([
		'taxonomy' => 'category',
		'hide_empty' => false,
		'name__like' => trim(jagawp_string_arg($args, 'search', 100, false)),
		'orderby' => 'name',
		'number' => 50,
		'lang' => '',
	]);
	if (is_wp_error($terms)) {
		jagawp_fail('manage_failed', jagawp_error_text($terms));
	}
	return ['categories' => array_map(static function (WP_Term $term): array {
		$parent = $term->parent ? get_term($term->parent, 'category') : null;
		return ['id' => $term->term_id, 'name' => jagawp_plain($term->name), 'parent' => $parent instanceof WP_Term ? jagawp_plain($parent->name) : null];
	}, $terms)];
}

/** A post as the dashboard lists it. Its content and password never leave the site. */
function jagawp_post_row(WP_Post $post): array
{
	$terms = static fn (string $taxonomy): array => $post->post_type === 'post' && is_array($found = get_the_terms($post, $taxonomy)) ? array_values($found) : [];
	$author = get_userdata((int) $post->post_author);
	$future = $post->post_status === 'future' ? strtotime($post->post_date_gmt . ' UTC') : false;
	return [
		'id' => $post->ID,
		'type' => $post->post_type,
		'title' => mb_substr(jagawp_plain($post->post_title), 0, 300),
		'slug' => jagawp_post_slug($post),
		'status' => $post->post_status,
		'date' => jagawp_wall_time($post->post_date),
		'author' => $author ? $author->display_name : '',
		'categories' => array_map(static fn (WP_Term $term): array => ['id' => $term->term_id, 'name' => jagawp_plain($term->name)], $terms('category')),
		'tags' => array_map(static fn (WP_Term $term): string => jagawp_plain($term->name), $terms('post_tag')),
		'password' => $post->post_password !== '',
		'sticky' => is_sticky($post->ID),
		'editing' => jagawp_post_lock($post->ID),
		'late' => $future !== false && $future < time() - JAGAWP_POST_LATE,
		'special' => jagawp_post_special($post),
		'link' => $post->post_status === 'publish' ? (string) get_permalink($post) : null,
		'rev' => jagawp_post_rev($post),
	];
}

/** A post's slug as a person reads it: one in another script is stored percent-encoded (and may be cut in the middle of a letter). */
function jagawp_post_slug(WP_Post $post): string
{
	$slug = urldecode($post->post_name);
	return mb_check_encoding($slug, 'UTF-8') ? $slug : $post->post_name;
}

/**
 * Who has the post open in the editor, else null. Read here because `wp_check_post_lock` ignores a lock of the current user, and
 * that is the owner's own open editor.
 */
function jagawp_post_lock(int $id): ?string
{
	[$time, $user] = explode(':', (string) get_post_meta($id, '_edit_lock', true)) + ['', ''];
	/** This filter is documented in wp-admin/includes/ajax-actions.php */
	if ((int) $time <= time() - (int) apply_filters('wp_check_post_lock_window', 150)) {
		return null;
	}
	$user = get_userdata((int) ($user ?: get_post_meta($id, '_edit_last', true)));
	return $user ? $user->display_name : '?';
}

/** What the site uses a page for: `front`, `posts`, `privacy`, or null. */
function jagawp_post_special(WP_Post $post): ?string
{
	if ($post->post_type !== 'page') {
		return null;
	}
	if (get_option('show_on_front') === 'page') {
		foreach (['front' => 'page_on_front', 'posts' => 'page_for_posts'] as $role => $option) {
			if ((int) get_option($option) === $post->ID) {
				return $role;
			}
		}
	}
	return (int) get_option('wp_page_for_privacy_policy') === $post->ID ? 'privacy' : null;
}

/**
 * A fingerprint of everything a change here could overwrite. Keyed with the site's own salt: it covers the content and the
 * password, and must not let anyone check a guess of them.
 */
function jagawp_post_rev(WP_Post $post): string
{
	$terms = [];
	foreach (['category', 'post_tag'] as $taxonomy) {
		$found = get_the_terms($post, $taxonomy);
		$ids = is_array($found) ? wp_list_pluck($found, 'term_id') : [];
		sort($ids);
		$terms[] = $ids;
	}
	$fields = [
		$post->ID, $post->post_type, $post->post_status, $post->post_title, $post->post_name, $post->post_date, $post->post_modified_gmt, $post->post_password,
		$post->post_author, $post->post_parent, hash('sha256', $post->post_content), hash('sha256', $post->post_excerpt), $terms, is_sticky($post->ID),
	];
	return substr(hash_hmac('sha256', serialize($fields), wp_salt('auth')), 0, 32);
}

/**
 * Signed `post_change` command → `{results: [{id, ok, title, from: {title, slug, status}, post, slug_taken} | {id, ok: false, title, code, message}]}`.
 * `{user, op, items: [{id, rev}], ...}` for up to 20 posts:
 * `edit` `{title, slug, categories, status}` (each optional; title and slug for one post only), `schedule` `{at}` (one post, a time
 * on the site's clock), `add_category` `{category}`, `trash`, `restore`, and `delete` (for good, only from the trash).
 * Each post is checked and changed on its own; none is started after the time budget (code `time`).
 */
function jagawp_action_post_change(array $args): array
{
	$user = jagawp_act_as($args);
	$op = jagawp_string_arg($args, 'op', 20);
	$items = jagawp_post_items($args);
	$change = jagawp_post_change_arg($op, $args, count($items));
	$deadline = microtime(true) + jagawp_cleanup_budget();
	$results = [];
	foreach ($items as $index => ['id' => $id, 'rev' => $rev]) {
		$post = get_post($id);
		$title = $post ? mb_substr(jagawp_plain($post->post_title), 0, 300) : '';
		$from = $post ? ['title' => $title, 'slug' => jagawp_post_slug($post), 'status' => $post->post_status] : null;
		try {
			if ($index > 0 && microtime(true) > $deadline) {
				jagawp_fail('time');
			}
			$results[] = ['id' => $id, 'ok' => true, 'title' => $title, 'from' => $from] + jagawp_change_post($post, $rev, $op, $change, $user);
		} catch (Jagawp_Failure $failure) {
			$results[] = ['id' => $id, 'ok' => false, 'title' => $title, 'code' => $failure->code_name, 'message' => mb_substr($failure->getMessage(), 0, 300)];
		}
	}
	return ['results' => $results];
}

/** The posts a command names: 1 to 20, each once, with the fingerprint the dashboard read. */
function jagawp_post_items(array $args): array
{
	$items = $args['items'] ?? null;
	if (!is_array($items) || !array_is_list($items) || !$items || count($items) > 20) {
		jagawp_fail('bad_command');
	}
	foreach ($items as $item) {
		if (!is_array($item) || !is_int($item['id'] ?? null) || $item['id'] < 1 || !is_string($item['rev'] ?? null) || !preg_match('/\A[a-f0-9]{32}\z/', $item['rev'])) {
			jagawp_fail('bad_command');
		}
	}
	if (count(array_unique(array_column($items, 'id'))) !== count($items)) {
		jagawp_fail('bad_command');
	}
	return $items;
}

/** What to change, checked once for every post of the command. */
function jagawp_post_change_arg(string $op, array $args, int $count): array
{
	if (in_array($op, ['trash', 'restore', 'delete'], true)) {
		return [];
	}
	if ($op === 'add_category') {
		return ['category' => jagawp_category_id($args['category'] ?? null)];
	}
	if ($op === 'schedule' && $count === 1) {
		return ['at' => jagawp_schedule_time(jagawp_string_arg($args, 'at', 16))];
	}
	if ($op !== 'edit') {
		jagawp_fail('bad_command');
	}
	$change = [];
	if (isset($args['title']) && $count === 1) {
		$change['title'] = trim(preg_replace('/[\x00-\x1F\x7F]+/u', ' ', jagawp_string_arg($args, 'title', 300)) ?? '');
	}
	if (isset($args['slug']) && $count === 1) {
		$change['slug'] = sanitize_title(jagawp_string_arg($args, 'slug', 200));
		if ($change['slug'] === '') {
			jagawp_fail('bad_slug');
		}
	}
	if (isset($args['categories']) && $count === 1) {
		if (!is_array($args['categories']) || !$args['categories'] || count($args['categories']) > 100) {
			jagawp_fail('bad_command');
		}
		$change['categories'] = array_values(array_unique(array_map('jagawp_category_id', $args['categories'])));
	}
	if (isset($args['status'])) {
		if (!in_array($args['status'], ['publish', 'draft', 'pending', 'private'], true)) {
			jagawp_fail('bad_command');
		}
		$change['status'] = $args['status'];
	}
	// Nothing to do, an empty title, or a field that is for one post only.
	$asked = array_intersect_key($args, array_flip(['title', 'slug', 'categories', 'status']));
	if (!$change || count($change) !== count($asked) || ($change['title'] ?? 'x') === '') {
		jagawp_fail('bad_command');
	}
	return $change;
}

/** The id of a category the site has. */
function jagawp_category_id(mixed $id): int
{
	if (!is_int($id) || $id < 1) {
		jagawp_fail('bad_command');
	}
	if (!get_term($id, 'category') instanceof WP_Term) {
		jagawp_fail('no_category');
	}
	return $id;
}

/** `2026-12-31T08:00` on the site's clock. WordPress would publish at once a time that has passed, so that is refused. */
function jagawp_schedule_time(string $at): DateTimeImmutable
{
	$time = DateTimeImmutable::createFromFormat('!Y-m-d\TH:i', $at, wp_timezone());
	// Another reading of the same text: a date that does not exist, or an hour the clock skips.
	if (!$time || $time->format('Y-m-d\TH:i') !== $at) {
		jagawp_fail('bad_time');
	}
	if ($time->getTimestamp() < time() + MINUTE_IN_SECONDS) {
		jagawp_fail('past_time');
	}
	return $time;
}

/** One post: every check, then the change. Returns the post's new row (null once deleted). */
function jagawp_change_post(?WP_Post $post, string $rev, string $op, array $change, WP_User $user): array
{
	if (!$post || !in_array($post->post_type, JAGAWP_POST_TYPES, true) || !in_array($post->post_status, [...JAGAWP_POST_STATUSES, 'trash'], true)) {
		jagawp_fail('no_post');
	}
	$status = $op === 'schedule' ? 'future' : ($change['status'] ?? null);
	jagawp_check_post_permission($post, $op, $status);
	$lock = jagawp_post_lock($post->ID);
	if ($lock !== null) {
		jagawp_fail('locked', $lock);
	}
	if (!hash_equals(jagawp_post_rev($post), $rev)) {
		jagawp_fail('changed');
	}
	if (($post->post_status === 'trash') !== in_array($op, ['restore', 'delete'], true)) {
		jagawp_fail($post->post_status === 'trash' ? 'in_trash' : 'not_trash');
	}
	$special = jagawp_post_special($post);
	if ($special !== null && ($op === 'trash' || ($status !== null && $status !== 'publish' && $post->post_status === 'publish'))) {
		jagawp_fail('special_' . $special);
	}

	if ($op === 'delete') {
		if (!wp_delete_post($post->ID, true)) {
			jagawp_fail('manage_failed', 'WordPress tidak bisa menghapus pos ini.');
		}
		return ['post' => null, 'slug_taken' => false];
	}
	if ($op === 'trash' && !EMPTY_TRASH_DAYS) {
		jagawp_fail('no_trash');
	}
	$fields = match ($op) {
		'edit' => jagawp_post_edit_fields($post, $change),
		'schedule' => jagawp_post_schedule_fields($post, $change['at']),
		'add_category' => jagawp_post_category_fields($post, [...wp_get_post_categories($post->ID), $change['category']]),
		default => [],
	};
	$saved = jagawp_keep_post_content($post, isset($fields['post_title']), static fn () => match ($op) {
		'trash' => wp_trash_post($post->ID),
		'restore' => wp_untrash_post($post->ID),
		// The template is left out: WordPress would drop one the theme does not list.
		default => wp_update_post(['ID' => $post->ID, 'page_template' => ''] + $fields, true),
	}, $op === 'schedule');
	if (!$saved || is_wp_error($saved)) {
		jagawp_fail('manage_failed', is_wp_error($saved) ? jagawp_error_text($saved) : 'WordPress menolak perubahan ini.');
	}
	update_post_meta($post->ID, '_edit_last', $user->ID);
	$post = get_post($post->ID);
	return [
		'post' => jagawp_post_row($post),
		'slug_taken' => isset($change['slug']) && $post->post_name !== $change['slug'],
	];
}

/** Asks WordPress what its update functions do not: whether this user may do this to this post. A role plugin's no counts. */
function jagawp_check_post_permission(WP_Post $post, string $op, ?string $status): void
{
	$needed = [in_array($op, ['trash', 'restore', 'delete'], true) ? 'delete_post' : 'edit_post'];
	if (in_array($status, ['publish', 'future', 'private'], true)) {
		$needed[] = 'publish_post';
	}
	foreach ($needed as $capability) {
		if (!current_user_can($capability, $post->ID)) {
			jagawp_fail('no_permission');
		}
	}
}

function jagawp_post_edit_fields(WP_Post $post, array $change): array
{
	$fields = [];
	if (isset($change['title'])) {
		// Plain text: what looks like a tag or an entity is shown as typed.
		$fields['post_title'] = wp_slash(str_replace(['<', '>'], ['&lt;', '&gt;'], preg_replace('/&(?=#?\w+;)/', '&amp;', $change['title'])));
	}
	if (isset($change['slug'])) {
		$fields['post_name'] = $change['slug'];
	}
	if (isset($change['categories'])) {
		$fields += jagawp_post_category_fields($post, $change['categories']);
	}
	if (isset($change['status'])) {
		$fields['post_status'] = $change['status'];
		// Visible now: WordPress would schedule a post whose date is still to come. A late one keeps its planned time.
		if (in_array($change['status'], ['publish', 'private'], true) && $post->post_date_gmt !== '0000-00-00 00:00:00' && strtotime($post->post_date_gmt . ' UTC') > time()) {
			$fields += ['edit_date' => true, 'post_date' => current_time('mysql'), 'post_date_gmt' => current_time('mysql', true)];
		}
	}
	return $fields;
}

function jagawp_post_schedule_fields(WP_Post $post, DateTimeImmutable $at): array
{
	if (!in_array($post->post_status, ['draft', 'pending', 'future'], true)) {
		jagawp_fail('no_schedule');
	}
	return [
		'post_status' => 'future',
		'edit_date' => true,
		'post_date' => $at->format('Y-m-d H:i:s'),
		'post_date_gmt' => $at->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s'),
	];
}

function jagawp_post_category_fields(WP_Post $post, array $categories): array
{
	if ($post->post_type !== 'post') {
		jagawp_fail('no_categories');
	}
	if (!current_user_can(get_taxonomy('category')->cap->assign_terms)) {
		jagawp_fail('no_permission');
	}
	return ['post_category' => array_values(array_unique($categories))];
}

/**
 * Runs one save of a post and keeps what it must not touch. WordPress filters the whole post on every save (embeds and scripts
 * go when the user may not write them), and gives a page the default template when the theme does not list its own. The last
 * filter before the database gets the stored content back, for the post and for the revision made of it. `$schedule`: a
 * post that came within a minute of its time while plugins worked stays scheduled, instead of being published now.
 */
function jagawp_keep_post_content(WP_Post $post, bool $new_title, callable $save, bool $schedule): mixed
{
	$keep = wp_slash(['post_content' => $post->post_content, 'post_excerpt' => $post->post_excerpt, 'post_content_filtered' => $post->post_content_filtered]
		+ ($new_title ? [] : ['post_title' => $post->post_title]));
	$data = static function (array $data, array $postarr) use ($post, $keep, $schedule): array {
		if ((int) ($postarr['ID'] ?? 0) === $post->ID && $data['post_type'] === $post->post_type) {
			return ($schedule && $data['post_status'] === 'publish' ? ['post_status' => 'future'] : []) + $keep + $data;
		}
		// A revision has no post_content_filtered of its own.
		return $data['post_type'] === 'revision' && (int) $data['post_parent'] === $post->ID ? array_diff_key($keep, ['post_content_filtered' => '']) + $data : $data;
	};
	$template = static fn (mixed $check, int $id, string $key): mixed => $id === $post->ID && $key === '_wp_page_template' ? true : $check;
	add_filter('wp_insert_post_data', $data, PHP_INT_MAX, 2);
	add_filter('update_post_metadata', $template, PHP_INT_MAX, 3);
	try {
		return $save();
	} finally {
		remove_filter('wp_insert_post_data', $data, PHP_INT_MAX);
		remove_filter('update_post_metadata', $template, PHP_INT_MAX);
	}
}
