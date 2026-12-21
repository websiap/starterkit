<?php
// Prints the site's database and wp-content as checksums, for tests/restore.ts (TC-37):
//   wp eval-file wp-content/plugins/jagawp-connector/tests/snapshot.php
// Leaves out what a restore keeps as it is: the connector's own options, table, and folder, transients, WP-Cron's
// schedule, and the folders backups skip. Rows keyed by the table prefix (`<prefix>user_roles`, user meta) are
// written with `{prefix}`, so a site restored under another prefix compares equal.

global $wpdb;
$prefix = $wpdb->base_prefix;
$normal = fn (string $name) => str_starts_with($name, $prefix) ? '{prefix}' . substr($name, strlen($prefix)) : $name;
$tables = [];
$options = [];
foreach ($wpdb->get_col($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($prefix) . '%')) as $table) {
	$suffix = substr($table, strlen($prefix));
	if ($suffix === 'jagawp_seen') {
		continue;
	}
	if ($suffix === 'options' || $suffix === 'usermeta') {
		$rows = $suffix === 'options'
			? $wpdb->get_results("SELECT option_name, option_value FROM `$table` WHERE option_name NOT LIKE 'jagawp\\_%' AND option_name NOT LIKE '\\_transient\\_%'
				AND option_name NOT LIKE '\\_site\\_transient\\_%' AND option_name <> 'cron' ORDER BY option_name", ARRAY_N)
			: $wpdb->get_results("SELECT user_id, meta_key, meta_value FROM `$table` ORDER BY umeta_id", ARRAY_N);
		$hash = hash_init('sha256');
		foreach ($rows as $row) {
			// In options only `<prefix>user_roles` follows the prefix; core names such as `wp_page_for_privacy_policy` do not.
			if ($suffix === 'usermeta' || $row[0] === $prefix . 'user_roles') {
				$row[count($row) - 2] = $normal($row[count($row) - 2]);
			}
			if ($suffix === 'options') {
				$options[$row[0]] = md5($row[1]);
			}
			hash_update($hash, implode("\0", $row) . "\n");
		}
		// Options by name after that rewrite: `jg_user_roles` and `wp_user_roles` sort differently.
		if ($suffix === 'options') {
			ksort($options);
			$hash = hash_init('sha256');
			hash_update($hash, serialize($options));
		}
		$tables[$suffix] = hash_final($hash);
	} else {
		$tables[$suffix] = $wpdb->get_row("CHECKSUM TABLE `$table`", ARRAY_N)[1];
	}
}
ksort($tables);

$work = (string) get_option('jagawp_backup_work');
$own = 'plugins/' . basename(dirname(JAGAWP_FILE)) . '/';
$base = strlen(WP_CONTENT_DIR) + 1;
$files = [];
$walk = new RecursiveIteratorIterator(new RecursiveDirectoryIterator(WP_CONTENT_DIR, FilesystemIterator::SKIP_DOTS | FilesystemIterator::UNIX_PATHS));
foreach ($walk as $file) {
	$path = substr($file->getPathname(), $base);
	if (!$file->isFile() || $file->isLink() || jagawp_backup_skipped($path, $work) || str_starts_with($path, $own)) {
		continue;
	}
	$files[$path] = $file->getSize() . ' ' . $file->getMTime() . (str_starts_with($path, 'uploads/jagawp-restore/') ? ' ' . hash_file('sha256', $file->getPathname()) : '');
}
ksort($files);
echo wp_json_encode(['prefix' => $prefix, 'tables' => $tables, 'options' => $options, 'files' => hash('sha256', serialize($files)), 'count' => count($files),
	'sample' => array_filter($files, fn ($path) => str_starts_with($path, 'uploads/jagawp-restore/'), ARRAY_FILTER_USE_KEY)]);
