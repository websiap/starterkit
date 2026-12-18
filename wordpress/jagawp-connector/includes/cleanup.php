<?php
// Cleanup (SPEC section 10): counts what can go and deletes it, for three kinds only: post revisions beyond the newest N of
// each post, transients whose time is up, and spam comments. The count and the delete of a kind use the same condition, and
// every DELETE repeats it, so a run removes what the count showed and nothing else (TC-31).

if (!defined('ABSPATH')) {
	exit;
}

/**
 * Signed `cleanup` command → `{revisions, transients, spam, complete}`. `{op: 'count' | 'run', revisions, transients, spam}`:
 * `revisions` is how many of each post's newest revisions stay (null leaves revisions alone), `transients` and `spam` are
 * booleans, and at least one kind must be asked for. A kind that is not asked for is 0. A run stops at its time budget with
 * `complete: false`, and a second run goes on.
 */
function jagawp_action_cleanup(array $args): array
{
	$op = $args['op'] ?? null;
	$keep = $args['revisions'] ?? null;
	$transients = $args['transients'] ?? null;
	$spam = $args['spam'] ?? null;
	if (!in_array($op, ['count', 'run'], true) || !is_bool($transients) || !is_bool($spam)
		|| ($keep !== null && (!is_int($keep) || $keep < 0 || $keep > 1000)) || ($keep === null && !$transients && !$spam)) {
		jagawp_fail('bad_command');
	}
	if ($op === 'count') {
		return [
			'revisions' => $keep === null ? 0 : jagawp_count_revisions($keep),
			'transients' => $transients ? jagawp_count_transients() : 0,
			'spam' => $spam ? jagawp_count_spam() : 0,
			'complete' => true,
		];
	}
	$deadline = microtime(true) + jagawp_cleanup_budget();
	$done = ['revisions' => 0, 'transients' => 0, 'spam' => 0];
	$complete = true;
	if ($keep !== null) {
		[$done['revisions'], $complete] = jagawp_delete_revisions($keep, $deadline);
	}
	if ($transients && $complete) {
		[$done['transients'], $complete] = jagawp_delete_transients($deadline);
	}
	if ($spam && $complete) {
		[$done['spam'], $complete] = jagawp_delete_spam($deadline);
	}
	return $done + ['complete' => $complete];
}

/** How long a run may work: most of what PHP allows here and at most 20 seconds, so the answer is sent before PHP stops it. */
function jagawp_cleanup_budget(): float
{
	$limit = (int) ini_get('max_execution_time');
	return $limit > 0 ? min(20.0, max(3.0, $limit * 0.6)) : 20.0;
}

/** A DELETE's number of rows; a database error ends the command with its words. */
function jagawp_delete_query(string $query): int
{
	global $wpdb;
	$rows = $wpdb->query($query);
	if ($rows === false) {
		jagawp_fail('manage_failed', $wpdb->last_error);
	}
	return (int) $rows;
}

function jagawp_count_query(string $query): int
{
	global $wpdb;
	$count = $wpdb->get_var($query);
	if ($wpdb->last_error !== '') {
		jagawp_fail('manage_failed', $wpdb->last_error);
	}
	return (int) $count;
}

// Revisions: those past the newest `$keep` (by date, then id) of each post, and their custom fields.

function jagawp_count_revisions(int $keep): int
{
	global $wpdb;
	return jagawp_count_query($wpdb->prepare(
		"SELECT COALESCE(SUM(n - %d), 0) FROM (SELECT COUNT(*) AS n FROM {$wpdb->posts} WHERE post_type = 'revision' GROUP BY post_parent HAVING n > %d) AS per_post",
		$keep,
		$keep,
	));
}

/** @return array{int, bool} Rows deleted, and whether nothing was left when it stopped. */
function jagawp_delete_revisions(int $keep, float $deadline): array
{
	global $wpdb;
	$deleted = 0;
	$parents = $wpdb->get_col($wpdb->prepare("SELECT post_parent FROM {$wpdb->posts} WHERE post_type = 'revision' GROUP BY post_parent HAVING COUNT(*) > %d", $keep));
	foreach ($parents as $parent) {
		// Every revision after the first `$keep`: the number past the end of a table is 18446744073709551615.
		$ids = $wpdb->get_col($wpdb->prepare(
			"SELECT ID FROM {$wpdb->posts} WHERE post_type = 'revision' AND post_parent = %d ORDER BY post_date DESC, ID DESC LIMIT 18446744073709551615 OFFSET %d",
			$parent,
			$keep,
		));
		foreach (array_chunk($ids, 500) as $chunk) {
			if (microtime(true) > $deadline) {
				return jagawp_cleaned_posts($deleted, false);
			}
			$in = implode(',', array_map('intval', $chunk));
			jagawp_delete_query("DELETE m FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE p.post_type = 'revision' AND p.ID IN ($in)");
			$deleted += jagawp_delete_query("DELETE FROM {$wpdb->posts} WHERE post_type = 'revision' AND ID IN ($in)");
		}
	}
	return jagawp_cleaned_posts($deleted, true);
}

/** Lets WordPress's cached lists of posts see that some are gone. */
function jagawp_cleaned_posts(int $deleted, bool $complete): array
{
	if ($deleted && function_exists('wp_cache_set_posts_last_changed')) {
		wp_cache_set_posts_last_changed();
	}
	return [$deleted, $complete];
}

// Transients: a transient is two options, its value and its timeout. Expired is a timeout in the past; both rows go, the value
// first, so that an interrupted run leaves a timeout (cleaned by the next run) and never a value that no longer expires.
// Site transients of a multisite network are in another table and not touched.

function jagawp_count_transients(): int
{
	global $wpdb;
	return jagawp_count_query($wpdb->prepare(
		"SELECT COUNT(*) FROM {$wpdb->options} WHERE (option_name LIKE %s OR option_name LIKE %s) AND option_value < %d",
		$wpdb->esc_like('_transient_timeout_') . '%',
		$wpdb->esc_like('_site_transient_timeout_') . '%',
		time(),
	));
}

/** @return array{int, bool} */
function jagawp_delete_transients(float $deadline): array
{
	global $wpdb;
	$deleted = 0;
	while (true) {
		$timeouts = $wpdb->get_col($wpdb->prepare(
			"SELECT option_name FROM {$wpdb->options} WHERE (option_name LIKE %s OR option_name LIKE %s) AND option_value < %d LIMIT 500",
			$wpdb->esc_like('_transient_timeout_') . '%',
			$wpdb->esc_like('_site_transient_timeout_') . '%',
			time(),
		));
		if (!$timeouts) {
			return [$deleted, true];
		}
		if (microtime(true) > $deadline) {
			return [$deleted, false];
		}
		$values = array_map(
			static fn (string $name): string => str_starts_with($name, '_site_transient_timeout_') ? '_site_transient_' . substr($name, 24) : '_transient_' . substr($name, 19),
			$timeouts,
		);
		jagawp_delete_options($values);
		$deleted += jagawp_delete_options($timeouts);
	}
}

function jagawp_delete_options(array $names): int
{
	global $wpdb;
	$marks = implode(',', array_fill(0, count($names), '%s'));
	return jagawp_delete_query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name IN ($marks)", ...$names));
}

// Spam comments: those WordPress marked `spam`, and their custom fields.

function jagawp_count_spam(): int
{
	global $wpdb;
	return jagawp_count_query("SELECT COUNT(*) FROM {$wpdb->comments} WHERE comment_approved = 'spam'");
}

/** @return array{int, bool} */
function jagawp_delete_spam(float $deadline): array
{
	global $wpdb;
	$deleted = 0;
	while (true) {
		$ids = $wpdb->get_col("SELECT comment_ID FROM {$wpdb->comments} WHERE comment_approved = 'spam' LIMIT 500");
		if (!$ids) {
			break;
		}
		if (microtime(true) > $deadline) {
			return jagawp_cleaned_comments($deleted, false);
		}
		$in = implode(',', array_map('intval', $ids));
		jagawp_delete_query("DELETE m FROM {$wpdb->commentmeta} m JOIN {$wpdb->comments} c ON c.comment_ID = m.comment_id WHERE c.comment_approved = 'spam' AND c.comment_ID IN ($in)");
		$deleted += jagawp_delete_query("DELETE FROM {$wpdb->comments} WHERE comment_approved = 'spam' AND comment_ID IN ($in)");
		clean_comment_cache($ids);
	}
	return jagawp_cleaned_comments($deleted, true);
}

function jagawp_cleaned_comments(int $deleted, bool $complete): array
{
	if ($deleted && function_exists('wp_cache_set_comments_last_changed')) {
		wp_cache_set_comments_last_changed();
	}
	return [$deleted, $complete];
}
