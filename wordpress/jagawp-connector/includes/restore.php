<?php
// Restore (docs/jagawp/SPEC.md section 12; design in docs/jagawp/phases/F5-backup.md, "Restore"). One action,
// `restore_step`, called again and again by the dashboard like `backup_step`: each call works at most
// JAGAWP_RESTORE_SECONDS and keeps where it is in the work folder, so a call repeated after a lost answer continues.
//
// This is the one exception to "no action writes an arbitrary file" (AGENTS.project.md). It writes only what a backup
// of this site holds: the backup's file list must carry this site's HMAC (the key never leaves the site), or a
// WordPress administrator must have turned on "Izinkan pemulihan" here within the hour (a site restored from zero
// has no key). Every file and database part is checked against the SHA-256 in that list before it is used. Files go
// only under wp-content, never into the excluded folders, the work folder, or the connector's own folder.

if (!defined('ABSPATH')) {
	exit;
}

const JAGAWP_RESTORE_SECONDS = 20;
const JAGAWP_RESTORE_ALLOW_OPTION = 'jagawp_restore_allowed_until';
const JAGAWP_RESTORE_ALLOW_SECONDS = 3600;
/** Objects asked for per step, and downloaded at once. */
const JAGAWP_RESTORE_NEED = 100;
const JAGAWP_RESTORE_PARALLEL = 4;

/** Whether "Izinkan pemulihan" is on: until when, or 0. */
function jagawp_restore_allowed_until(): int
{
	$until = (int) get_option(JAGAWP_RESTORE_ALLOW_OPTION, 0);
	return $until > time() ? $until : 0;
}

function jagawp_restore_allow(bool $on): void
{
	$on ? update_option(JAGAWP_RESTORE_ALLOW_OPTION, time() + JAGAWP_RESTORE_ALLOW_SECONDS, false) : delete_option(JAGAWP_RESTORE_ALLOW_OPTION);
}

/** The connector's own folder under wp-content/plugins: a restore never writes or deletes there. */
function jagawp_restore_own_folder(): string
{
	return 'plugins/' . basename(dirname(JAGAWP_FILE)) . '/';
}

/** A path from a file list: relative, under wp-content, without `.`, `..`, empty parts, or backslashes. */
function jagawp_restore_safe_path(string $path): bool
{
	if ($path === '' || strlen($path) > 4096 || preg_match('/[\x00\\\\\t\n\r]/', $path) || $path[0] === '/') {
		return false;
	}
	foreach (explode('/', $path) as $part) {
		if ($part === '' || $part === '.' || $part === '..') {
			return false;
		}
	}
	return true;
}

/** Whether a restore leaves a path alone: excluded from backups, the work folder, or the connector itself. */
function jagawp_restore_kept(string $path, string $work): bool
{
	return jagawp_backup_skipped($path, $work) || str_starts_with($path, jagawp_restore_own_folder());
}

/**
 * WordPress's own maintenance file (as during updates), shown to visitors while tables and files are swapped. The restore's
 * next step, signed by the dashboard, gets through (includes/gate.php). WordPress ignores the file once it is 10 minutes
 * old, so each step writes it again, and a restore that is interrupted shows the site again by itself.
 */
function jagawp_restore_maintenance(bool $on): void
{
	$file = ABSPATH . '.maintenance';
	if ($on) {
		$connection = jagawp_connection();
		$plugin = plugin_basename(JAGAWP_FILE);
		$gate = var_export('/' . dirname($plugin) . '/includes/gate.php', true);
		$known = var_export(['site' => (int) $connection['site'], 'key' => $connection['key'], 'plugin' => $plugin], true);
		$code = '<?php $upgrading = ' . time() . ";\n"
			. "\$gate = (defined('WP_PLUGIN_DIR') ? WP_PLUGIN_DIR : WP_CONTENT_DIR . '/plugins') . $gate;\n"
			. "if (is_file(\$gate)) {\n\trequire_once \$gate;\n\tif (jagawp_restore_gate($known)) {\n\t\t\$upgrading = 0;\n\t}\n}\n";
		// Through a rename: a visitor never reads half a file, which would let them in.
		$temp = ABSPATH . '.maintenance-' . bin2hex(random_bytes(4));
		if (@file_put_contents($temp, $code) !== strlen($code) || !@rename($temp, $file)) {
			@unlink($temp);
			return;
		}
		if (function_exists('opcache_invalidate')) {
			@opcache_invalidate($file, true);
		}
	} elseif (is_file($file)) {
		@unlink($file);
	}
}

/**
 * One step of a restore. Args: `restore` (UUID), `backup` (the backup's UUID), `scope` (`db`, `files`, or `both`),
 * `manifest` and `index` (presigned GETs of the backup's file list and index), `urls` ([{key, url}] presigned GETs of
 * objects asked for before). Answers the phase, what needs a URL, progress, and at the end `done`.
 */
function jagawp_action_restore_step(array $args): array
{
	$uuid = '/\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z/';
	$restore = is_string($args['restore'] ?? null) ? $args['restore'] : '';
	$backup = is_string($args['backup'] ?? null) ? $args['backup'] : '';
	$scope = $args['scope'] ?? '';
	if (!preg_match($uuid, $restore) || !preg_match($uuid, $backup) || !in_array($scope, ['db', 'files', 'both'], true)) {
		jagawp_fail('bad_command');
	}
	@set_time_limit(120);
	$deadline = microtime(true) + JAGAWP_RESTORE_SECONDS;
	$work = jagawp_backup_work();
	// No dashes: a new backup clears folders named like a UUID, never a restore's.
	$dir = "$work/restore_" . str_replace('-', '', $restore);
	$state_file = "$dir/state.json";
	if (!is_dir($dir)) {
		foreach (glob("$work/restore_*", GLOB_ONLYDIR) ?: [] as $old) {
			jagawp_backup_remove($old);
		}
		if (!wp_mkdir_p("$dir/files") || !wp_mkdir_p("$dir/db")) {
			jagawp_fail('restore_space', 'Folder kerja pemulihan tidak bisa dibuat di wp-content.');
		}
		$tag = substr(md5($restore), 0, 6);
		jagawp_backup_save($state_file, ['phase' => 'check', 'backup' => $backup, 'scope' => $scope, 'signed' => false,
			'plan_line' => 0, 'fetched' => [], 'part' => 0, 'offset' => 0, 'tables' => [], 'tmp' => "jgr{$tag}_", 'old' => "jgo{$tag}_",
			'place_line' => 0, 'placed' => 0, 'deleted' => 0, 'maintenance' => false]);
	}
	// A step sent again while the first still runs (its answer came too late) waits for it, then goes on from what it saved.
	// Released when the request ends.
	$lock = fopen("$dir/lock", 'c');
	if ($lock) {
		flock($lock, LOCK_EX);
		$deadline = microtime(true) + JAGAWP_RESTORE_SECONDS;
	}
	$state = jagawp_backup_json($state_file, null);
	if (!is_array($state) || $state['backup'] !== $backup || $state['scope'] !== $scope) {
		jagawp_fail('restore_state', 'Catatan pemulihan di situs tidak cocok. Mulai pemulihan baru.');
	}
	if ($state['phase'] === 'done') {
		return jagawp_restore_answer($dir, $state);
	}
	$urls = [];
	foreach ((array) ($args['urls'] ?? []) as $u) {
		if (is_array($u) && is_string($u['key'] ?? null) && is_string($u['url'] ?? null) && preg_match('#\Ahttps?://#', $u['url'])) {
			$urls[$u['key']] = $u['url'];
		}
	}
	if (in_array($state['phase'], ['swap', 'files', 'clean'], true)) {
		jagawp_restore_maintenance(true);
		$state['maintenance'] = true;
	}
	try {
		while (microtime(true) < $deadline) {
			$progressed = match ($state['phase']) {
				'check' => jagawp_restore_check($dir, $state, (string) ($args['manifest'] ?? ''), (string) ($args['index'] ?? '')),
				'plan' => jagawp_restore_plan($dir, $work, $state, $deadline),
				'fetch' => jagawp_restore_fetch($dir, $state, $urls, $deadline),
				'db' => jagawp_restore_db($dir, $state, $deadline),
				'swap' => jagawp_restore_swap($dir, $state, $state_file),
				'files' => jagawp_restore_files($dir, $work, $state, $deadline),
				'clean' => jagawp_restore_clean($dir, $work, $state),
				'finish' => jagawp_restore_finish($dir, $state),
				default => false,
			};
			jagawp_backup_save($state_file, $state);
			if (!$progressed || $state['phase'] === 'done') {
				break;
			}
		}
	} catch (Jagawp_Failure $failure) {
		// A restore that stops shows the site again: its tables are either all old or all new (one RENAME TABLE).
		if ($state['maintenance']) {
			jagawp_restore_maintenance(false);
			$state['maintenance'] = false;
			jagawp_backup_save($state_file, $state);
		}
		throw $failure;
	}
	return jagawp_restore_answer($dir, $state);
}

function jagawp_restore_answer(string $dir, array $state): array
{
	$need = [];
	if ($state['phase'] === 'fetch') {
		foreach (array_keys(jagawp_backup_json("$dir/objects.json", [])) as $key) {
			if (empty($state['fetched'][$key]) && count($need) < JAGAWP_RESTORE_NEED) {
				$need[] = ['key' => $key];
			}
		}
	}
	return ['phase' => $state['phase'], 'done' => $state['phase'] === 'done', 'need' => $need, 'signed' => $state['signed'],
		'objects' => (int) ($state['objects'] ?? 0), 'fetched' => count($state['fetched']), 'tables' => count($state['tables']),
		'placed' => $state['placed'], 'deleted' => $state['deleted']];
}

/** The decoded file list: its JSON body, as stored in the work folder after the check. */
function jagawp_restore_manifest(string $dir): array
{
	$manifest = jagawp_backup_json("$dir/manifest.json", null);
	if (!is_array($manifest)) {
		jagawp_fail('restore_state', 'Catatan pemulihan di situs rusak. Mulai pemulihan baru.');
	}
	return $manifest;
}

/**
 * Downloads the file list and checks it: this site's HMAC, or "Izinkan pemulihan" turned on; the backup it names; this
 * site's address; safe paths. Then the index, which says where each content lives in the bucket.
 */
function jagawp_restore_check(string $dir, array &$state, string $manifest_url, string $index_url): bool
{
	if (!preg_match('#\Ahttps?://#', $manifest_url) || !preg_match('#\Ahttps?://#', $index_url)) {
		jagawp_fail('bad_command');
	}
	jagawp_restore_download_one($manifest_url, "$dir/manifest.json.gz");
	$text = @gzdecode((string) file_get_contents("$dir/manifest.json.gz"));
	if (!is_string($text) || !preg_match('/\A([^\n]+)\n([0-9a-f]{64})\n\z/', $text, $parts)) {
		jagawp_fail('restore_manifest', 'Daftar file backup tidak terbaca.');
	}
	$key = get_option(JAGAWP_BACKUP_KEY_OPTION);
	$signed = is_string($key) && preg_match('/\A[0-9a-f]{64}\z/', $key) && hash_equals(hash_hmac('sha256', $parts[1], $key), $parts[2]);
	if (!$signed && !jagawp_restore_allowed_until()) {
		jagawp_fail('restore_not_allowed');
	}
	$manifest = json_decode($parts[1], true);
	if (!is_array($manifest) || ($manifest['v'] ?? null) !== 1 || ($manifest['backup'] ?? null) !== $state['backup']
		|| !is_array($manifest['files'] ?? null) || !is_array($manifest['db'] ?? null) || !is_string($manifest['prefix'] ?? null)
		|| !preg_match('/\A\w{1,32}\z/', $manifest['prefix'])) {
		jagawp_fail('restore_manifest', 'Daftar file backup tidak terbaca.');
	}
	$home = fn (string $url) => strtolower(untrailingslashit(preg_replace('#\Ahttps?://#i', '', $url)));
	if ($home((string) ($manifest['home'] ?? '')) !== $home(home_url())) {
		jagawp_fail('restore_address', 'Backup ini dari ' . ($manifest['home'] ?? '?') . ', bukan dari ' . home_url() . '.');
	}
	foreach ($manifest['files'] as $file) {
		if (!is_array($file) || !is_string($file[0] ?? null) || !jagawp_restore_safe_path($file[0]) || !is_int($file[1] ?? null)
			|| !is_int($file[2] ?? null) || !preg_match('/\A[0-9a-f]{64}\z/', (string) ($file[3] ?? ''))) {
			jagawp_fail('restore_manifest', 'Daftar file backup memuat jalur yang tidak aman.');
		}
	}
	foreach ($manifest['db'] as $part) {
		if (!is_array($part) || !preg_match('/\Adb-\d{4}\.sql\.gz\z/', (string) ($part[0] ?? '')) || !preg_match('/\A[0-9a-f]{64}\z/', (string) ($part[2] ?? ''))) {
			jagawp_fail('restore_manifest', 'Daftar file backup tidak terbaca.');
		}
	}
	jagawp_backup_save("$dir/manifest.json", $manifest);
	jagawp_restore_download_one($index_url, "$dir/index.json.gz");
	$index = json_decode((string) @gzdecode((string) file_get_contents("$dir/index.json.gz")), true);
	if (!is_array($index['items'] ?? null)) {
		jagawp_fail('restore_manifest', 'Indeks backup tidak terbaca.');
	}
	jagawp_backup_save("$dir/index.json", $index['items']);
	@unlink("$dir/manifest.json.gz");
	@unlink("$dir/index.json.gz");
	$state['signed'] = (bool) $signed;
	$state['prefix'] = $manifest['prefix'];
	$state['phase'] = 'plan';
	return true;
}

/**
 * Which files to write (place.tsv: path, size, mtime, SHA-256) and which objects to download (objects.json). A file
 * whose current content already has the listed SHA-256 is left as it is; the backup's hash cache spares hashing it.
 */
function jagawp_restore_plan(string $dir, string $work, array &$state, float $deadline): bool
{
	$manifest = jagawp_restore_manifest($dir);
	$index = jagawp_backup_json("$dir/index.json", []);
	$objects = jagawp_backup_json("$dir/objects.json", []);
	$add = function (string $sha) use ($index, &$objects): void {
		$entry = $index[$sha] ?? null;
		if (!is_array($entry) || !is_string($entry[0] ?? null) || !preg_match('#\A(?:blobs/[0-9a-f]{64}|packs/[0-9a-f]{32})\z#', $entry[0])) {
			jagawp_fail('restore_manifest', 'Isi sebuah file tidak tercatat di indeks backup.');
		}
		$objects[$entry[0]][$sha] = [(int) $entry[1], (int) $entry[2]];
	};
	if ($state['scope'] !== 'db') {
		$cache = [];
		foreach (jagawp_backup_tsv(dirname($dir) . '/hashcache.tsv') as $row) {
			if (count($row) === 5) {
				$cache[$row[0]] = $row;
			}
		}
		$out = fopen("$dir/place.tsv", $state['plan_line'] ? 'ab' : 'wb');
		$base = basename($work);
		$count = count($manifest['files']);
		for ($line = $state['plan_line']; $line < $count; $line++) {
			[$path, $size, $mtime, $sha] = $manifest['files'][$line];
			$state['plan_line'] = $line + 1;
			if (jagawp_restore_kept($path, $base)) {
				continue;
			}
			$file = WP_CONTENT_DIR . '/' . $path;
			if (is_file($file) && !is_link($file) && filesize($file) === $size) {
				$hit = $cache[$path] ?? null;
				$current = $hit && (int) $hit[1] === $size && (int) $hit[2] === filemtime($file) ? $hit[3] : @hash_file('sha256', $file);
				if ($current === $sha) {
					continue;
				}
			}
			fwrite($out, "$path\t$size\t$mtime\t$sha\n");
			$add($sha);
			if (microtime(true) >= $deadline) {
				fclose($out);
				jagawp_backup_save("$dir/objects.json", $objects);
				return false;
			}
		}
		fclose($out);
	}
	if ($state['scope'] !== 'files') {
		foreach ($manifest['db'] as [$name, , $sha]) {
			$objects["@db/$name"] = ['db' => $sha];
		}
	}
	jagawp_backup_save("$dir/objects.json", $objects);
	$state['objects'] = count($objects);
	$state['phase'] = 'fetch';
	return true;
}

/** Downloads a presigned URL into a file, or fails the step. */
function jagawp_restore_download_one(string $url, string $file): void
{
	$handle = fopen($file, 'wb');
	$ch = curl_init($url);
	curl_setopt_array($ch, [CURLOPT_FILE => $handle, CURLOPT_TIMEOUT => 60, CURLOPT_FOLLOWLOCATION => false, CURLOPT_FAILONERROR => true]);
	$ok = curl_exec($ch);
	$code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
	$error = curl_error($ch);
	curl_close($ch);
	fclose($handle);
	if (!$ok) {
		jagawp_fail('restore_s3', $code ? "Penyimpanan menjawab HTTP $code saat mengunduh." : "Penyimpanan tidak bisa dihubungi dari situs: $error");
	}
}

/**
 * Downloads the objects that have a URL, JAGAWP_RESTORE_PARALLEL at a time, and keeps from each only what its SHA-256
 * says: a blob whole, a pack's listed contents one by one, a database part. Anything else fails the restore.
 */
function jagawp_restore_fetch(string $dir, array &$state, array $urls, float $deadline): bool
{
	$objects = jagawp_backup_json("$dir/objects.json", []);
	$queue = [];
	foreach ($objects as $key => $entries) {
		if (empty($state['fetched'][$key]) && isset($urls[$key])) {
			$queue[] = $key;
		}
	}
	$multi = curl_multi_init();
	$running = [];
	while ($queue || $running) {
		while ($queue && count($running) < JAGAWP_RESTORE_PARALLEL && microtime(true) < $deadline) {
			$key = array_shift($queue);
			$file = "$dir/obj-" . md5($key);
			$handle = fopen($file, 'wb');
			$ch = curl_init($urls[$key]);
			curl_setopt_array($ch, [CURLOPT_FILE => $handle, CURLOPT_TIMEOUT => 90, CURLOPT_FOLLOWLOCATION => false, CURLOPT_FAILONERROR => true]);
			curl_multi_add_handle($multi, $ch);
			$running[(int) $ch] = ['ch' => $ch, 'handle' => $handle, 'key' => $key, 'file' => $file];
		}
		if (!$running) {
			break;
		}
		curl_multi_exec($multi, $active);
		curl_multi_select($multi, 0.1);
		while ($info = curl_multi_info_read($multi)) {
			$ch = $info['handle'];
			$entry = $running[(int) $ch];
			unset($running[(int) $ch]);
			$code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
			$error = curl_error($ch);
			curl_multi_remove_handle($multi, $ch);
			curl_close($ch);
			fclose($entry['handle']);
			if ($info['result'] !== CURLE_OK || $code !== 200) {
				@unlink($entry['file']);
				curl_multi_close($multi);
				jagawp_fail('restore_s3', $code ? "Penyimpanan menjawab HTTP $code saat mengunduh {$entry['key']}." : "Penyimpanan tidak bisa dihubungi dari situs: $error");
			}
			jagawp_restore_unpack($dir, $entry['key'], $objects[$entry['key']], $entry['file']);
			$state['fetched'][$entry['key']] = true;
		}
	}
	curl_multi_close($multi);
	if (count($state['fetched']) < count($objects)) {
		return false;
	}
	$state['phase'] = $state['scope'] === 'files' ? 'swap' : 'db';
	return true;
}

/** Checks a downloaded object against the SHA-256s it must hold and keeps its contents in files/ or db/. */
function jagawp_restore_unpack(string $dir, string $key, array $entries, string $file): void
{
	$bad = fn () => jagawp_fail('restore_checksum', "Isi backup tidak cocok dengan daftar filenya ($key). Backup ini rusak.");
	if (isset($entries['db'])) {
		if (hash_file('sha256', $file) !== $entries['db']) {
			@unlink($file);
			$bad();
		}
		rename($file, "$dir/db/" . basename($key));
		return;
	}
	if (str_starts_with($key, 'blobs/')) {
		// A large file's own object: hashed from disk, never read into memory.
		$sha = substr($key, 6);
		if (!isset($entries[$sha]) || hash_file('sha256', $file) !== $sha) {
			@unlink($file);
			$bad();
		}
		rename($file, "$dir/files/$sha");
		return;
	}
	$handle = fopen($file, 'rb');
	foreach ($entries as $sha => [$offset, $size]) {
		$data = (string) stream_get_contents($handle, $size, $offset);
		if (strlen($data) !== $size || hash('sha256', $data) !== $sha) {
			fclose($handle);
			@unlink($file);
			$bad();
		}
		if (file_put_contents("$dir/files/$sha", $data) === false) {
			jagawp_fail('restore_space', 'Folder kerja pemulihan tidak bisa ditulis. Periksa ruang disk situs.');
		}
	}
	fclose($handle);
	@unlink($file);
}

/**
 * Imports the database parts into tables with a temporary prefix, one statement per line, resuming at the saved part
 * and byte. Only DROP TABLE, CREATE TABLE, and INSERT of the backup's own tables are accepted. The connector's table of
 * used command ids is left out: the site keeps its own. Until the swap the site runs on its old tables.
 */
function jagawp_restore_db(string $dir, array &$state, float $deadline): bool
{
	global $wpdb;
	$manifest = jagawp_restore_manifest($dir);
	$prefix = $state['prefix'];
	mysqli_query($wpdb->dbh, "SET SESSION sql_mode = 'NO_AUTO_VALUE_ON_ZERO', foreign_key_checks = 0");
	$pattern = '/\A(DROP TABLE IF EXISTS|CREATE TABLE|INSERT INTO) `' . preg_quote($prefix, '/') . '([^`]{1,64})`/';
	while ($state['part'] < count($manifest['db'])) {
		$name = $manifest['db'][$state['part']][0];
		$gz = gzopen("$dir/db/$name", 'rb');
		if (!$gz) {
			jagawp_fail('restore_state', "Bagian database $name hilang dari folder kerja. Mulai pemulihan baru.");
		}
		if ($state['offset']) {
			gzseek($gz, $state['offset']);
		}
		while (($line = gzgets($gz)) !== false) {
			$line = rtrim($line, "\n");
			if ($line === '') {
				continue;
			}
			if (!preg_match($pattern, $line, $match)) {
				gzclose($gz);
				jagawp_fail('restore_db', "Isi database backup tidak dikenali di $name.");
			}
			$suffix = $match[2];
			if ($suffix !== 'jagawp_seen') {
				$sql = $match[1] . ' `' . $state['tmp'] . $suffix . '`' . substr($line, strlen($match[0]));
				if (!mysqli_query($wpdb->dbh, $sql)) {
					$error = mysqli_error($wpdb->dbh);
					gzclose($gz);
					jagawp_fail('restore_db', "Tabel $prefix$suffix tidak bisa dipulihkan: $error");
				}
				$state['tables'][$suffix] = true;
			}
			$state['offset'] = gztell($gz);
			if (microtime(true) >= $deadline) {
				gzclose($gz);
				return false;
			}
		}
		gzclose($gz);
		$state['part']++;
		$state['offset'] = 0;
	}
	if (empty($state['tables']['options'])) {
		jagawp_fail('restore_db', 'Backup ini tidak memuat tabel options.');
	}
	$state['phase'] = 'swap';
	return true;
}

/** Runs a statement on the driver itself. `$wpdb->prepare` hides each `%` behind a placeholder only `$wpdb->query` undoes. */
function jagawp_restore_query(string $sql): void
{
	global $wpdb;
	if (!mysqli_query($wpdb->dbh, $wpdb->remove_placeholder_escape($sql))) {
		jagawp_fail('restore_db', 'Database tidak bisa ditukar: ' . mysqli_error($wpdb->dbh));
	}
}

/**
 * Maintenance on, then the database swap: the connector's own options (connection, keys, work folder) copied into the
 * new tables, the connector kept active, a different table prefix carried over (a site restored from zero), and one
 * RENAME TABLE that puts every new table in place at once. Repeated after a lost answer, it sees the swap done.
 */
function jagawp_restore_swap(string $dir, array &$state, string $state_file): bool
{
	global $wpdb;
	if (!$state['maintenance']) {
		jagawp_restore_maintenance(true);
		$state['maintenance'] = true;
		jagawp_backup_save($state_file, $state);
	}
	if ($state['scope'] === 'files') {
		$state['phase'] = 'files';
		return true;
	}
	$tmp = $state['tmp'];
	$old = $state['old'];
	$now = $wpdb->base_prefix;
	$suffixes = array_keys($state['tables']);
	$left = $wpdb->get_col($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($tmp) . '%'));
	if ($left) {
		$options = "`{$tmp}options`";
		jagawp_restore_query("DELETE FROM $options WHERE option_name LIKE 'jagawp\\_%'");
		jagawp_restore_query("INSERT INTO $options (option_name, option_value, autoload) SELECT option_name, option_value, autoload FROM `{$wpdb->options}` WHERE option_name LIKE 'jagawp\\_%'");
		$from = $state['prefix'];
		if ($from !== $now) {
			// WordPress keys a few rows by the table prefix: roles in options, capabilities and settings in usermeta.
			$length = strlen($from) + 1;
			$like = $wpdb->esc_like($from) . '%';
			jagawp_restore_query($wpdb->prepare("UPDATE $options SET option_name = CONCAT(%s, SUBSTRING(option_name, $length)) WHERE option_name = %s", $now, $from . 'user_roles'));
			if (!empty($state['tables']['usermeta'])) {
				jagawp_restore_query($wpdb->prepare("UPDATE `{$tmp}usermeta` SET meta_key = CONCAT(%s, SUBSTRING(meta_key, $length)) WHERE meta_key LIKE %s", $now, $like));
			}
		}
		$plugin = plugin_basename(JAGAWP_FILE);
		$active = $wpdb->get_var("SELECT option_value FROM $options WHERE option_name = 'active_plugins'");
		$list = is_string($active) ? maybe_unserialize($active) : [];
		if (!is_array($list) || !in_array($plugin, $list, true)) {
			$list = array_values(array_merge(is_array($list) ? $list : [], [$plugin]));
			jagawp_restore_query("DELETE FROM $options WHERE option_name = 'active_plugins'");
			jagawp_restore_query($wpdb->prepare("INSERT INTO $options (option_name, option_value, autoload) VALUES ('active_plugins', %s, 'yes')", serialize($list)));
		}
		$existing = array_flip($wpdb->get_col($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($now) . '%')));
		$renames = [];
		foreach ($suffixes as $suffix) {
			if (isset($existing[$now . $suffix])) {
				$renames[] = "`$now$suffix` TO `$old$suffix`";
			}
			$renames[] = "`$tmp$suffix` TO `$now$suffix`";
		}
		jagawp_restore_query('RENAME TABLE ' . implode(', ', $renames));
	}
	foreach ($wpdb->get_col($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($old) . '%')) as $table) {
		jagawp_restore_query("DROP TABLE `$table`");
	}
	wp_cache_flush();
	$state['phase'] = $state['scope'] === 'db' ? 'finish' : 'files';
	return true;
}

/** Writes each changed file (through a temporary file and a rename in its folder), with its mtime. */
function jagawp_restore_files(string $dir, string $work, array &$state, float $deadline): bool
{
	$root = realpath(WP_CONTENT_DIR);
	$line = 0;
	foreach (jagawp_backup_tsv("$dir/place.tsv") as [$path, , $mtime, $sha]) {
		if ($line++ < $state['place_line']) {
			continue;
		}
		$target = WP_CONTENT_DIR . '/' . $path;
		$folder = dirname($target);
		if (!is_dir($folder) && !wp_mkdir_p($folder)) {
			jagawp_fail('restore_space', "Folder untuk $path tidak bisa dibuat.");
		}
		$real = realpath($folder);
		if ($real === false || ($real !== $root && !str_starts_with($real, $root . '/'))) {
			jagawp_fail('restore_manifest', "Jalur $path keluar dari wp-content.");
		}
		$temp = "$folder/.jagawp-restore-" . bin2hex(random_bytes(4));
		if (!@copy("$dir/files/$sha", $temp) || !@rename($temp, $target)) {
			@unlink($temp);
			jagawp_fail('restore_space', "File $path tidak bisa ditulis. Periksa izin folder dan ruang disk.");
		}
		@touch($target, (int) $mtime);
		$state['placed']++;
		$state['place_line'] = $line;
		if (microtime(true) >= $deadline) {
			return false;
		}
	}
	$state['phase'] = 'clean';
	return true;
}

/** Deletes files under wp-content the backup does not have, except where a restore never touches. */
function jagawp_restore_clean(string $dir, string $work, array &$state): bool
{
	$listed = [];
	foreach (jagawp_restore_manifest($dir)['files'] as $file) {
		$listed[$file[0]] = true;
	}
	$base = strlen(WP_CONTENT_DIR) + 1;
	$name = basename($work);
	$walk = new RecursiveIteratorIterator(new RecursiveCallbackFilterIterator(
		new RecursiveDirectoryIterator(WP_CONTENT_DIR, FilesystemIterator::SKIP_DOTS | FilesystemIterator::UNIX_PATHS),
		fn (SplFileInfo $file) => !$file->isLink() && !jagawp_restore_kept(substr($file->getPathname(), $base) . ($file->isDir() ? '/' : ''), $name),
	), RecursiveIteratorIterator::LEAVES_ONLY, RecursiveIteratorIterator::CATCH_GET_CHILD);
	$gone = [];
	foreach ($walk as $file) {
		$relative = substr($file->getPathname(), $base);
		if ($file->isFile() && !isset($listed[$relative])) {
			$gone[] = $file->getPathname();
		}
	}
	foreach ($gone as $file) {
		if (@unlink($file)) {
			$state['deleted']++;
		}
	}
	$state['phase'] = 'finish';
	return true;
}

/** Maintenance off, the work files removed (the state stays, so a repeated call answers the same), the switch off. */
function jagawp_restore_finish(string $dir, array &$state): bool
{
	jagawp_restore_maintenance(false);
	$state['maintenance'] = false;
	jagawp_backup_remove("$dir/files");
	jagawp_backup_remove("$dir/db");
	foreach (glob("$dir/*") ?: [] as $file) {
		if (basename($file) !== 'state.json') {
			@unlink($file);
		}
	}
	jagawp_restore_allow(false);
	wp_cache_flush();
	$state['phase'] = 'done';
	return true;
}
