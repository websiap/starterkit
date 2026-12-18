<?php
// Deleting the plugin removes the connection, the maintenance mode switch, and the table of used command ids.

if (!defined('WP_UNINSTALL_PLUGIN')) {
	exit;
}

global $wpdb;
delete_option('jagawp_connector');
delete_option('jagawp_connector_db');
delete_option('jagawp_maintenance');
$wpdb->query("DROP TABLE IF EXISTS {$wpdb->prefix}jagawp_seen");
