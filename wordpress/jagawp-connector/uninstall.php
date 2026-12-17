<?php
// Deleting the plugin removes the connection and the table of used command ids.

if (!defined('WP_UNINSTALL_PLUGIN')) {
	exit;
}

global $wpdb;
delete_option('jagawp_connector');
delete_option('jagawp_connector_db');
$wpdb->query("DROP TABLE IF EXISTS {$wpdb->prefix}jagawp_seen");
