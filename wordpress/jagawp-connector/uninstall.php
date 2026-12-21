<?php
// Deleting the plugin removes the connection, the maintenance mode switch, the table of used command ids, and the
// backup work folder with its options. Without the backup key, a restore needs "Izinkan pemulihan" (SPEC section 12).

if (!defined('WP_UNINSTALL_PLUGIN')) {
	exit;
}

global $wpdb;
delete_option('jagawp_connector');
delete_option('jagawp_connector_db');
delete_option('jagawp_maintenance');
$wpdb->query("DROP TABLE IF EXISTS {$wpdb->prefix}jagawp_seen");
$work = get_option('jagawp_backup_work');
if (is_string($work) && preg_match('/\Ajagawp-work-[0-9a-f]{32}\z/', $work) && is_dir(WP_CONTENT_DIR . "/$work")) {
	$items = new RecursiveIteratorIterator(new RecursiveDirectoryIterator(WP_CONTENT_DIR . "/$work", FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
	foreach ($items as $item) {
		$item->isDir() && !$item->isLink() ? @rmdir($item->getPathname()) : @unlink($item->getPathname());
	}
	@rmdir(WP_CONTENT_DIR . "/$work");
}
delete_option('jagawp_backup_work');
delete_option('jagawp_backup_key');
delete_option('jagawp_restore_allowed_until');
