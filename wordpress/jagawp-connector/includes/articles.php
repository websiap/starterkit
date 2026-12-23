<?php
// Articles written in the dashboard (SPEC section 15): each becomes one new post here, made as the dashboard's login user. The
// dashboard names every article-and-site pair with one random key: the post keeps it, so however often a send is repeated there
// is one post. A post stays a draft, marked unfinished, until its image, categories, and tags are in place.

if (!defined('ABSPATH')) {
	exit;
}

const JAGAWP_ARTICLE_KEY = '_jagawp_article';
/** On a post whose making was not completed: the next try goes on with it. */
const JAGAWP_ARTICLE_UNFINISHED = '_jagawp_unfinished';
/** On an attachment that came with an article: the SHA-256 of the file. */
const JAGAWP_ARTICLE_IMAGE = '_jagawp_image';
const JAGAWP_ARTICLE_BYTES = 40000;
const JAGAWP_ARTICLE_IMAGE_BYTES = 1572864;

/**
 * Whether content is only what the dashboard's articles are made of (src/features/siteposts/blocks.ts; shared examples in
 * tests/vectors.json): WordPress's paragraph, heading, list, quote, code, and separator blocks in the exact forms below, every
 * one closed where it should be, and text without a raw `<`, `>`, `[`, or unknown entity. Checked whatever the user may write.
 */
function jagawp_check_blocks(string $content): bool
{
	if (!mb_check_encoding($content, 'UTF-8') || preg_match('/[\x00-\x08\x0B-\x1F\x7F]/', $content)) {
		return false;
	}
	$opening = [
		'<!-- wp:paragraph -->' => 'wp:paragraph', '<!-- wp:heading -->' => 'wp:heading', '<!-- wp:heading {"level":3} -->' => 'wp:heading', '<!-- wp:heading {"level":4} -->' => 'wp:heading',
		'<!-- wp:list -->' => 'wp:list', '<!-- wp:list {"ordered":true} -->' => 'wp:list', '<!-- wp:list-item -->' => 'wp:list-item', '<!-- wp:quote -->' => 'wp:quote',
		'<!-- wp:code -->' => 'wp:code', '<!-- wp:separator -->' => 'wp:separator',
		'<p>' => 'p', '<h2 class="wp-block-heading">' => 'h2', '<h3 class="wp-block-heading">' => 'h3', '<h4 class="wp-block-heading">' => 'h4',
		'<ul class="wp-block-list">' => 'ul', '<ol class="wp-block-list">' => 'ol', '<li>' => 'li', '<blockquote class="wp-block-quote">' => 'blockquote', '<pre class="wp-block-code">' => 'pre',
		'<strong>' => 'strong', '<em>' => 'em', '<s>' => 's', '<code>' => 'code',
	];
	// Where each may stand; text may stand in the last group and in the marks.
	$marks = ['strong', 'em', 's', 'code', 'a'];
	$text = ['p', 'h2', 'h3', 'h4', 'li', ...$marks];
	$blocks = ['', 'blockquote'];
	$inside = [
		'wp:paragraph' => $blocks, 'wp:heading' => $blocks, 'wp:list' => [...$blocks, 'li'], 'wp:quote' => $blocks, 'wp:code' => $blocks, 'wp:separator' => $blocks,
		'wp:list-item' => ['ul', 'ol'], 'p' => ['wp:paragraph'], 'h2' => ['wp:heading'], 'h3' => ['wp:heading'], 'h4' => ['wp:heading'], 'ul' => ['wp:list'], 'ol' => ['wp:list'],
		'li' => ['wp:list-item'], 'blockquote' => ['wp:quote'], 'pre' => ['wp:code'], 'strong' => $text, 'em' => $text, 's' => $text, 'code' => [...$text, 'pre'], 'a' => $text,
	];
	$stack = [''];
	$tokens = preg_split('/(<!--.*?-->|<[^>]*>)/s', $content, -1, PREG_SPLIT_DELIM_CAPTURE | PREG_SPLIT_NO_EMPTY);
	foreach ($tokens === false ? ['<'] : $tokens as $token) {
		$in = end($stack);
		if ($token[0] !== '<') {
			$known = preg_replace('/&(?:amp|lt|gt|#091|#047);/', '', $token);
			if (strpbrk($known, '<>[&') !== false || (trim($token) !== '' && !in_array($in, $text, true))) {
				return false;
			}
			continue;
		}
		if ($token === '<br>' || $token === '<hr class="wp-block-separator has-alpha-channel-opacity"/>') {
			if (!in_array($in, $token === '<br>' ? $text : ['wp:separator'], true)) {
				return false;
			}
			continue;
		}
		if (preg_match('/\A(?:<!-- \/(wp:[a-z-]+) -->|<\/([a-z0-9]+)>)\z/', $token, $match)) {
			if ($in === '' || array_pop($stack) !== ($match[2] ?? $match[1])) {
				return false;
			}
			continue;
		}
		$name = $opening[$token] ?? match (true) {
			(bool) preg_match('/\A<!-- wp:list {"ordered":true,"start":[1-9]\d{0,4}} -->\z/', $token) => 'wp:list',
			(bool) preg_match('/\A<ol start="[1-9]\d{0,4}" class="wp-block-list">\z/', $token) => 'ol',
			(bool) preg_match('/\A<a href="(?:https?:\/\/|mailto:)[^\s"\'<>\[\]]+">\z/', $token) => 'a',
			default => null,
		};
		if ($name === null || !in_array($in, $inside[$name], true)) {
			return false;
		}
		$stack[] = $name;
	}
	return count($stack) === 1;
}

/**
 * Signed `article_options` command → `{authors: [{id, name}], author, categories: [{id, name}], timezone, cron_late}`: what the
 * send dialog offers for this site. `{user, author, categories}` are what the last article sent here used (0 and none at first):
 * what still exists of them comes back, else the login user and the site's default category.
 */
function jagawp_action_article_options(array $args): array
{
	$user = jagawp_act_as($args);
	$wanted = jagawp_int_arg($args, 'author', 0, PHP_INT_MAX, 0);
	$fields = ['ID', 'display_name', 'user_login'];
	$users = get_users(['capability' => ['edit_posts'], 'orderby' => 'display_name', 'number' => 200, 'fields' => $fields]);
	$listed = array_map(static fn (object $row): int => (int) $row->ID, $users);
	$extra = array_filter([$user->ID, $wanted], static fn (int $id): bool => $id > 0 && !in_array($id, $listed, true) && user_can($id, 'edit_posts'));
	if ($extra) {
		$users = [...get_users(['include' => array_values(array_unique($extra)), 'fields' => $fields]), ...$users];
	}
	$names = array_count_values(array_map(static fn (object $row): string => $row->display_name, $users));
	$authors = array_map(static fn (object $row): array => [
		'id' => (int) $row->ID,
		// Two of one name are told apart by their login.
		'name' => $names[$row->display_name] > 1 || $row->display_name === '' ? trim($row->display_name . ' (' . $row->user_login . ')') : $row->display_name,
	], $users);

	$ids = is_array($args['categories'] ?? null) ? array_slice(array_filter($args['categories'], static fn (mixed $id): bool => is_int($id) && $id > 0), 0, 100) : [];
	$term = static fn (int $id): ?WP_Term => ($found = get_term($id, 'category')) instanceof WP_Term ? $found : null;
	$categories = array_values(array_filter(array_map($term, $ids))) ?: array_values(array_filter([$term((int) get_option('default_category'))]));
	return [
		'authors' => $authors,
		'author' => $wanted > 0 && in_array($wanted, array_column($authors, 'id'), true) ? $wanted : $user->ID,
		'categories' => array_map(static fn (WP_Term $found): array => ['id' => $found->term_id, 'name' => jagawp_plain($found->name)], $categories),
		'timezone' => wp_timezone_string(),
		'cron_late' => jagawp_cron_late(),
	];
}

/**
 * Signed `article_create` command → `{post: {id, status, link}}`. `{user, key, title, content, excerpt, tags, author, categories,
 * status, at, image}`: `content` is blocks in base64 (a firewall takes HTML in a form for an attack), `status` is `publish`,
 * `draft`, or `future` with `at` (a Unix time), `image` is null or `{id, token, bytes, sha256, alt}`. A finished post with the
 * key is answered as it is, also from the trash; an unfinished one is completed.
 */
function jagawp_action_article_create(array $args): array
{
	$user = jagawp_act_as($args);
	$key = jagawp_article_key($args);
	return jagawp_article_locked($key, 10, static function () use ($args, $user, $key): array {
		$post = jagawp_article_post($key);
		if ($post && !jagawp_article_unfinished($post)) {
			return ['post' => jagawp_article_answer($post)];
		}
		$article = jagawp_article_arg($args, $user);
		if ($post && jagawp_post_lock($post->ID) !== null) {
			jagawp_fail('post_open');
		}
		if ($post && $post->post_status === 'trash') {
			// Someone threw the half-made draft away: it stays there, and the article starts again.
			delete_post_meta($post->ID, JAGAWP_ARTICLE_KEY);
			$post = null;
		}
		return ['post' => jagawp_article_answer(jagawp_make_article($post, $article, $key, $user))];
	});
}

/** Signed `article_find` command → `{post}` with the post of a key, null when there is none or it was never finished. Reads only. */
function jagawp_action_article_find(array $args): array
{
	$key = jagawp_article_key($args);
	return jagawp_article_locked($key, 0, static function () use ($key): array {
		$post = jagawp_article_post($key);
		return ['post' => $post && !jagawp_article_unfinished($post) ? jagawp_article_answer($post) : null];
	});
}

function jagawp_article_key(array $args): string
{
	$key = jagawp_string_arg($args, 'key', 32);
	if (!preg_match('/\A[a-f0-9]{32}\z/', $key)) {
		jagawp_fail('bad_command');
	}
	return $key;
}

/** Runs one try for a key at a time, over every PHP process: MySQL frees the lock itself when a request dies. */
function jagawp_article_locked(string $key, int $wait, callable $run): array
{
	global $wpdb;
	// The lock belongs to the whole database server: the site's own tables make its name.
	$name = 'jagawp_' . substr(hash('sha256', DB_NAME . '|' . $wpdb->prefix . '|' . $key), 0, 40);
	if ((string) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, %d)', $name, $wait)) !== '1') {
		jagawp_fail('busy');
	}
	try {
		return $run();
	} finally {
		$wpdb->get_var($wpdb->prepare('SELECT RELEASE_LOCK(%s)', $name));
	}
}

/** The post with a key, whatever its status. Asked of the database itself: a cache may not know a post another request just made. */
function jagawp_article_post(string $key): ?WP_Post
{
	global $wpdb;
	$id = (int) $wpdb->get_var($wpdb->prepare("SELECT p.ID FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key = %s AND m.meta_value = %s AND p.post_type = 'post' ORDER BY p.ID LIMIT 1", JAGAWP_ARTICLE_KEY, $key));
	if (!$id) {
		return null;
	}
	clean_post_cache($id);
	return get_post($id);
}

/** Marked, and never made public: a try that stopped right after publishing left only the mark behind. */
function jagawp_article_unfinished(WP_Post $post): bool
{
	return get_post_meta($post->ID, JAGAWP_ARTICLE_UNFINISHED, true) !== '' && in_array($post->post_status, ['draft', 'auto-draft', 'trash'], true);
}

function jagawp_article_answer(WP_Post $post): array
{
	return ['id' => $post->ID, 'status' => $post->post_status, 'link' => $post->post_status === 'publish' ? (string) get_permalink($post) : null];
}

/** The article a command carries, with every rule checked before anything is written. */
function jagawp_article_arg(array $args, WP_User $user): array
{
	$one_line = static fn (string $text): string => trim(preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $text) ?? '');
	$title = $one_line(jagawp_string_arg($args, 'title', 300));
	$excerpt = jagawp_string_arg($args, 'excerpt', 500, false);
	$status = jagawp_string_arg($args, 'status', 10);
	$author = jagawp_int_arg($args, 'author', 1, PHP_INT_MAX);
	$tags = $args['tags'] ?? null;
	$categories = $args['categories'] ?? null;
	if ($title === '' || !in_array($status, ['publish', 'draft', 'future'], true) || !is_array($tags) || count($tags) > 20 || !is_array($categories) || !$categories || count($categories) > 100) {
		jagawp_fail('bad_command');
	}
	foreach ($tags as $tag) {
		if (!is_string($tag) || $one_line($tag) === '' || mb_strlen($tag) > 200) {
			jagawp_fail('bad_command');
		}
	}
	$content = base64_decode(jagawp_string_arg($args, 'content', 60000), true);
	if ($content === false || $content === '' || strlen($content) > JAGAWP_ARTICLE_BYTES || !jagawp_check_blocks($content)) {
		jagawp_fail('bad_content');
	}

	$needed = ['edit_posts', get_taxonomy('category')->cap->assign_terms];
	if ($status !== 'draft') {
		$needed[] = 'publish_posts';
	}
	if ($author !== $user->ID) {
		$needed[] = 'edit_others_posts';
	}
	if ($tags) {
		$needed[] = get_taxonomy('post_tag')->cap->assign_terms;
	}
	if (is_array($args['image'] ?? null)) {
		$needed[] = 'upload_files';
	}
	foreach ($needed as $capability) {
		if (!current_user_can($capability)) {
			jagawp_fail('no_permission');
		}
	}
	if (!get_userdata($author) || !user_can($author, 'edit_posts') || (is_multisite() && !is_user_member_of_blog($author) && !is_super_admin($author))) {
		jagawp_fail('bad_author');
	}
	$at = null;
	if ($status === 'future') {
		$at = jagawp_int_arg($args, 'at', 1, 4102444800);
		if ($at < time() + MINUTE_IN_SECONDS) {
			jagawp_fail('past_time');
		}
	}
	return [
		'title' => $title, 'content' => $content, 'excerpt' => trim($excerpt), 'tags' => array_values(array_map($one_line, $tags)), 'author' => $author,
		'categories' => array_values(array_unique(array_map('jagawp_category_id', $categories))), 'status' => $status, 'at' => $at, 'image' => jagawp_article_image_arg($args['image'] ?? null),
	];
}

function jagawp_article_image_arg(mixed $image): ?array
{
	if ($image === null) {
		return null;
	}
	if (!is_array($image) || !is_int($image['id'] ?? null) || $image['id'] < 1 || !is_string($image['token'] ?? null) || !preg_match('/\A[a-f0-9]{64}\z/', $image['token'])
		|| !is_int($image['bytes'] ?? null) || $image['bytes'] < 1 || $image['bytes'] > JAGAWP_ARTICLE_IMAGE_BYTES
		|| !is_string($image['sha256'] ?? null) || !preg_match('/\A[a-f0-9]{64}\z/', $image['sha256']) || !is_string($image['alt'] ?? null) || mb_strlen($image['alt']) > 300) {
		jagawp_fail('bad_command');
	}
	return $image;
}

/** Makes the post, or completes `$post`: a draft first, then its image and tags, and what visitors see last. */
function jagawp_make_article(?WP_Post $post, array $article, string $key, WP_User $user): WP_Post
{
	// Plain text: what looks like a tag or an entity is shown as typed.
	$plain = static fn (string $text): string => str_replace(['<', '>'], ['&lt;', '&gt;'], preg_replace('/&(?=#?\w+;)/', '&amp;', $text));
	$fields = wp_slash([
		'post_type' => 'post', 'post_status' => 'draft', 'post_title' => $plain($article['title']), 'post_content' => $article['content'], 'post_excerpt' => $plain($article['excerpt']),
	]) + ['post_author' => $article['author'], 'post_category' => $article['categories']];
	$id = $post ? wp_update_post(['ID' => $post->ID] + $fields, true)
		: wp_insert_post($fields + ['meta_input' => [JAGAWP_ARTICLE_KEY => $key, JAGAWP_ARTICLE_UNFINISHED => '1']], true);
	jagawp_article_saved($id);

	jagawp_article_image($id, $article);
	// Names of tags the site does not have become new ones.
	$tagged = wp_set_post_terms($id, wp_slash($article['tags']), 'post_tag');
	if (is_wp_error($tagged)) {
		jagawp_fail('manage_failed', jagawp_error_text($tagged));
	}
	update_post_meta($id, '_edit_last', $user->ID);
	if ($article['status'] !== 'draft') {
		$date = $article['at'] === null ? [] : ['edit_date' => true, 'post_date' => wp_date('Y-m-d H:i:s', $article['at']), 'post_date_gmt' => gmdate('Y-m-d H:i:s', $article['at'])];
		// The image may have taken longer than the time that was left: then nothing is published.
		if ($article['at'] !== null && $article['at'] <= time()) {
			jagawp_fail('past_time');
		}
		jagawp_article_saved(wp_update_post(['ID' => $id, 'post_status' => $article['status']] + $date, true));
	}
	delete_post_meta($id, JAGAWP_ARTICLE_UNFINISHED);
	return get_post($id);
}

function jagawp_article_saved(int|WP_Error $saved): void
{
	if (!$saved || is_wp_error($saved)) {
		jagawp_fail('manage_failed', is_wp_error($saved) ? jagawp_error_text($saved) : 'WordPress menolak pos ini.');
	}
}

/** Gives the post the article's image: the one an earlier try already stored, or a new one from the dashboard. */
function jagawp_article_image(int $post, array $article): void
{
	$image = $article['image'];
	$current = (int) get_post_thumbnail_id($post);
	$stored = $current ? (string) get_post_meta($current, JAGAWP_ARTICLE_IMAGE, true) : '';
	if ($current && $stored !== ($image['sha256'] ?? '')) {
		// The article was changed after a failed try. Only a file that came with it is removed.
		delete_post_thumbnail($post);
		if ($stored !== '') {
			wp_delete_attachment($current, true);
		}
		$current = 0;
	}
	if ($image === null) {
		return;
	}
	if (!$current) {
		$current = jagawp_fetch_article_image($post, $image, $article);
		if (!set_post_thumbnail($post, $current)) {
			jagawp_fail('manage_failed', 'WordPress tidak memasang gambar unggulan.');
		}
	}
	update_post_meta($current, '_wp_attachment_image_alt', wp_slash(sanitize_text_field($image['alt'])));
}

/**
 * Fetches the image from the dashboard this site is connected to (its address is never in the command), without redirects and
 * with the send's one-time token in a header, and gives it to the media library when it is exactly the file that was announced.
 */
function jagawp_fetch_article_image(int $post, array $image, array $article): int
{
	require_once ABSPATH . 'wp-admin/includes/file.php';
	require_once ABSPATH . 'wp-admin/includes/media.php';
	require_once ABSPATH . 'wp-admin/includes/image.php';
	$file = wp_tempnam('jagawp-image.jpg');
	try {
		$response = wp_remote_get(jagawp_connection()['dashboard'] . '/api/article-image/' . $image['id'], [
			'timeout' => 30, 'redirection' => 0, 'stream' => true, 'filename' => $file, 'limit_response_size' => $image['bytes'] + 1,
			'headers' => ['X-Jagawp-Token' => $image['token']],
		]);
		if (is_wp_error($response) || wp_remote_retrieve_response_code($response) !== 200) {
			jagawp_fail('image_fetch', is_wp_error($response) ? $response->get_error_message() : 'HTTP ' . wp_remote_retrieve_response_code($response));
		}
		clearstatcache(true, $file);
		if (filesize($file) !== $image['bytes'] || !hash_equals($image['sha256'], (string) hash_file('sha256', $file)) || wp_get_image_mime($file) !== 'image/jpeg') {
			jagawp_fail('bad_image');
		}
		$name = substr(sanitize_title(remove_accents($article['title'])), 0, 60);
		$id = media_handle_sideload(
			['name' => (preg_match('/\A[a-z0-9-]*[a-z0-9]/', $name, $match) ? $match[0] : 'gambar') . '.jpg', 'tmp_name' => $file],
			$post,
			null,
			['post_author' => $article['author'], 'post_title' => wp_slash($article['title'])],
		);
		if (is_wp_error($id)) {
			jagawp_fail('manage_failed', jagawp_error_text($id));
		}
		update_post_meta($id, JAGAWP_ARTICLE_IMAGE, $image['sha256']);
		return $id;
	} finally {
		if (is_file($file)) {
			wp_delete_file($file);
		}
	}
}
