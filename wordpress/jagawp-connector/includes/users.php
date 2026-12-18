<?php
// WordPress users (SPEC section 10): list, add, change role, and delete with the posts moved to another user. The site always
// keeps an administrator (TC-29): the last one can be neither deleted nor given another role, here, whatever the dashboard
// shows. A new user gets no password from us: WordPress emails them its own link to choose one.

if (!defined('ABSPATH')) {
	exit;
}

/** The logins of the administrators, as `state` lists them and as every change of a user answers (the dashboard keeps them). */
function jagawp_admin_logins(): array
{
	return get_users(['role' => 'administrator', 'fields' => 'user_login', 'orderby' => 'login']);
}

/** An integer argument within its range, else the command is malformed. */
function jagawp_int_arg(array $args, string $key, int $min, int $max, ?int $default = null): int
{
	$value = array_key_exists($key, $args) ? $args[$key] : $default;
	if (!is_int($value) || $value < $min || $value > $max) {
		jagawp_fail('bad_command');
	}
	return $value;
}

/** A string argument, at most `$max` characters, else the command is malformed. */
function jagawp_string_arg(array $args, string $key, int $max, bool $required = true): string
{
	$value = $args[$key] ?? '';
	if (!is_string($value) || mb_strlen($value) > $max || ($required && $value === '')) {
		jagawp_fail('bad_command');
	}
	return $value;
}

/** A role's key: a role this site has. */
function jagawp_role_arg(array $args): string
{
	$role = jagawp_string_arg($args, 'role', 60);
	if (!get_role($role)) {
		jagawp_fail('bad_role');
	}
	return $role;
}

/** The user a command names, or `no_user`. */
function jagawp_user_arg(array $args, string $key = 'id'): WP_User
{
	$user = get_userdata(jagawp_int_arg($args, $key, 1, PHP_INT_MAX));
	if (!$user) {
		jagawp_fail($key === 'id' ? 'no_user' : 'no_reassign');
	}
	return $user;
}

/** Whether another administrator would be left if this user stopped being one. */
function jagawp_guard_last_admin(WP_User $user): void
{
	if (!in_array('administrator', $user->roles, true)) {
		return;
	}
	if (!get_users(['role' => 'administrator', 'exclude' => [$user->ID], 'number' => 1, 'fields' => 'ID'])) {
		jagawp_fail('last_admin', 'Minimal harus ada satu administrator.');
	}
}

/**
 * Signed `users` command → `{users, total, roles}`. `{search, role, page, per_page}`: a page of users by login (`search` looks in
 * login, email, and names; `role` is a role's key, empty for all), with the number of posts of each, and every role of the site.
 */
function jagawp_action_users(array $args): array
{
	$search = trim(jagawp_string_arg($args, 'search', 60, false));
	$role = jagawp_string_arg($args, 'role', 60, false);
	$query = new WP_User_Query([
		'number' => jagawp_int_arg($args, 'per_page', 1, 100, 20),
		'paged' => jagawp_int_arg($args, 'page', 1, 100000, 1),
		'orderby' => 'login',
		'order' => 'ASC',
		'search' => $search === '' ? '' : '*' . $search . '*',
		'search_columns' => ['user_login', 'user_email', 'user_nicename', 'display_name'],
		'role' => $role,
		'count_total' => true,
	]);
	$users = $query->get_results();
	$posts = jagawp_posts_by_author(wp_list_pluck($users, 'ID'));
	$roles = [];
	foreach (wp_roles()->get_names() as $key => $name) {
		$roles[] = ['key' => (string) $key, 'name' => wp_strip_all_tags(translate_user_role($name))];
	}
	return [
		'users' => array_map(static fn (WP_User $user): array => [
			'id' => $user->ID,
			'login' => $user->user_login,
			'name' => $user->display_name,
			'email' => $user->user_email,
			'roles' => array_values($user->roles),
			'registered' => ($time = strtotime($user->user_registered . ' UTC')) ? gmdate('Y-m-d\TH:i:s\Z', $time) : null,
			'posts' => $posts[$user->ID] ?? 0,
		], $users),
		'total' => (int) $query->get_total(),
		'roles' => $roles,
	];
}

/** How many posts of the kinds WordPress lists in its admin each of these users wrote, by user id. */
function jagawp_posts_by_author(array $ids): array
{
	global $wpdb;
	$types = array_values(get_post_types(['show_ui' => true]));
	if (!$ids || !$types) {
		return [];
	}
	$rows = $wpdb->get_results($wpdb->prepare(
		sprintf(
			"SELECT post_author, COUNT(*) AS n FROM {$wpdb->posts} WHERE post_author IN (%s) AND post_type IN (%s) AND post_status != 'auto-draft' GROUP BY post_author",
			implode(',', array_fill(0, count($ids), '%d')),
			implode(',', array_fill(0, count($types), '%s')),
		),
		...$ids,
		...$types,
	));
	return array_column(array_map(static fn (object $row): array => [(int) $row->post_author, (int) $row->n], $rows ?: []), 1, 0);
}

/**
 * Signed `user_add` command → `{id, login, mailed, admins}`. `{login, email, role}`: the user gets a random password nobody
 * sees, and WordPress's own email with a link to choose one. `mailed` says whether that email was sent: when it was not,
 * the user can still use "Lost your password?" on the login page.
 */
function jagawp_action_user_add(array $args): array
{
	$login = jagawp_string_arg($args, 'login', 60);
	$email = jagawp_string_arg($args, 'email', 100);
	$role = jagawp_role_arg($args);
	if (!validate_username($login) || sanitize_user($login, true) !== $login) {
		jagawp_fail('bad_login');
	}
	if (username_exists($login)) {
		jagawp_fail('user_exists');
	}
	if (!is_email($email)) {
		jagawp_fail('bad_email');
	}
	if (email_exists($email)) {
		jagawp_fail('email_exists');
	}
	$id = wp_insert_user(['user_login' => $login, 'user_email' => $email, 'role' => $role, 'user_pass' => wp_generate_password(24)]);
	if (is_wp_error($id)) {
		jagawp_fail('manage_failed', jagawp_error_text($id));
	}
	return ['id' => $id, 'login' => $login, 'mailed' => jagawp_mail_new_user($id), 'admins' => jagawp_admin_logins()];
}

/** Sends WordPress's "set your password" email to a new user; whether WordPress's mailer accepted it. */
function jagawp_mail_new_user(int $id): bool
{
	$sent = false;
	$failed = false;
	$on_sent = static function () use (&$sent): void {
		$sent = true;
	};
	$on_failed = static function () use (&$failed): void {
		$failed = true;
	};
	add_action('wp_mail_succeeded', $on_sent);
	add_action('wp_mail_failed', $on_failed);
	wp_new_user_notification($id, null, 'user');
	remove_action('wp_mail_succeeded', $on_sent);
	remove_action('wp_mail_failed', $on_failed);
	return $sent && !$failed;
}

/** Signed `user_role` command → `{id, login, admins}`. `{id, role}`: the user's one role from now on. */
function jagawp_action_user_role(array $args): array
{
	$user = jagawp_user_arg($args);
	$role = jagawp_role_arg($args);
	if ($role !== 'administrator') {
		jagawp_guard_last_admin($user);
	}
	$user->set_role($role);
	return ['id' => $user->ID, 'login' => $user->user_login, 'admins' => jagawp_admin_logins()];
}

/**
 * Signed `user_delete` command → `{id, login, reassigned_to, admins}`. `{id, reassign}`: all of the user's posts go to the
 * user `reassign`, who must be another user of the site.
 */
function jagawp_action_user_delete(array $args): array
{
	$user = jagawp_user_arg($args);
	$target = jagawp_user_arg($args, 'reassign');
	if ($target->ID === $user->ID) {
		jagawp_fail('bad_command');
	}
	jagawp_guard_last_admin($user);
	require_once ABSPATH . 'wp-admin/includes/user.php';
	if (!wp_delete_user($user->ID, $target->ID)) {
		jagawp_fail('manage_failed', 'WordPress tidak bisa menghapus pengguna ini.');
	}
	return ['id' => $user->ID, 'login' => $user->user_login, 'reassigned_to' => $target->user_login, 'admins' => jagawp_admin_logins()];
}
