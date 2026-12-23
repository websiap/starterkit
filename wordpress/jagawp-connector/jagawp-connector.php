<?php
/**
 * Plugin Name: Jagawp Connector
 * Description: Menghubungkan situs ini ke dashboard Jagawp, supaya situs bisa dipantau dan diperbarui dari satu tempat.
 * Version: 0.6.0
 * Requires at least: 6.4
 * Requires PHP: 8.3
 * Author: Jagawp
 * License: GPLv2 or later
 * Text Domain: jagawp-connector
 * Update URI: false
 *
 * The site keeps only the dashboard's public key: nothing stored here can sign a command. See docs/jagawp/SPEC.md,
 * section 4, and src/features/sites/protocol.ts for the other side.
 */

if (!defined('ABSPATH')) {
	exit;
}

const JAGAWP_VERSION = '0.6.0';
const JAGAWP_FILE = __FILE__;
const JAGAWP_PROTOCOL = 1;
const JAGAWP_OPTION = 'jagawp_connector';
const JAGAWP_DB_OPTION = 'jagawp_connector_db';
const JAGAWP_DB_VERSION = 1;

require_once __DIR__ . '/includes/protocol.php';
require_once __DIR__ . '/includes/commands.php';
require_once __DIR__ . '/includes/login.php';
require_once __DIR__ . '/includes/update.php';
require_once __DIR__ . '/includes/manage.php';
require_once __DIR__ . '/includes/maintenance.php';
require_once __DIR__ . '/includes/cleanup.php';
require_once __DIR__ . '/includes/users.php';
require_once __DIR__ . '/includes/posts.php';
require_once __DIR__ . '/includes/articles.php';
require_once __DIR__ . '/includes/backup.php';
require_once __DIR__ . '/includes/restore.php';
require_once __DIR__ . '/includes/enroll.php';
require_once __DIR__ . '/includes/admin.php';

register_activation_hook(__FILE__, 'jagawp_install');
