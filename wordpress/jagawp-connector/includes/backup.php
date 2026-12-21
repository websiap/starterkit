<?php
// Backups (docs/jagawp/SPEC.md section 12; design in docs/jagawp/phases/F5-backup.md). One action, `backup_step`,
// called again and again by the dashboard: each call does at most JAGAWP_BACKUP_SECONDS of work, keeps where it is in
// a work folder, uploads what has a presigned URL, and asks for URLs for what is ready next. The bucket's keys never
// come here: only presigned URLs for single objects under this site's folder, signed with each object's Content-MD5.
//
// It only reads the site: files under wp-content and the database. It writes only its own work folder, the hash cache
// in it, and two options of its own (the work folder's name and the key that signs each backup's file list).

if (!defined('ABSPATH')) {
	exit;
}

const JAGAWP_BACKUP_SECONDS = 20;
const JAGAWP_BACKUP_WORK_OPTION = 'jagawp_backup_work';
const JAGAWP_BACKUP_KEY_OPTION = 'jagawp_backup_key';
/** Files under this size go into packs; larger ones are objects of their own. */
const JAGAWP_BACKUP_SMALL = 262144;
const JAGAWP_BACKUP_PACK = 16777216;
/** Files over this size are uploaded in parts of JAGAWP_BACKUP_PART bytes (S3 multipart upload). */
const JAGAWP_BACKUP_MULTIPART = 67108864;
const JAGAWP_BACKUP_PART = 16777216;
/** A database part ends after this many bytes of SQL (before gzip). */
const JAGAWP_BACKUP_DB_PART = 16777216;
/** No more items are made while this many bytes wait for upload, so the work folder stays small. */
const JAGAWP_BACKUP_PENDING = 67108864;
const JAGAWP_BACKUP_PARALLEL = 4;
/** Top-level folders of wp-content that are never backed up: caches, upgrades, and other backup plugins' archives. */
const JAGAWP_BACKUP_SKIP = ['cache', 'upgrade', 'upgrade-temp-backup', 'updraft', 'ai1wm-backups', 'backups-dup-lite', 'backups-dup-pro',
	'backup-db', 'backupwordpress', 'wpvivid_backup', 'wpvividbackups', 'backupbuddy_backups', 'et-cache', 'litespeed'];
/** The same under wp-content/uploads. */
const JAGAWP_BACKUP_SKIP_UPLOADS = ['backwpup', 'pb_backupbuddy', 'wp-migrate-db', 'jetpack_backup', 'wpo-cache'];

/** The work folder: wp-content/jagawp-work-<random>, made on first use, closed to web visitors. */
function jagawp_backup_work(): string
{
	$name = get_option(JAGAWP_BACKUP_WORK_OPTION);
	if (!is_string($name) || !preg_match('/\Ajagawp-work-[0-9a-f]{32}\z/', $name)) {
		$name = 'jagawp-work-' . bin2hex(random_bytes(16));
		update_option(JAGAWP_BACKUP_WORK_OPTION, $name, false);
	}
	$dir = WP_CONTENT_DIR . '/' . $name;
	if (!is_dir($dir) && !wp_mkdir_p($dir)) {
		jagawp_fail('backup_space', 'Folder kerja backup tidak bisa dibuat di wp-content.');
	}
	foreach (['index.php' => "<?php\n// Silence.\n", '.htaccess' => "Require all denied\nDeny from all\n",
		'web.config' => "<?xml version=\"1.0\"?>\n<configuration><system.webServer><authorization><deny users=\"*\" /></authorization></system.webServer></configuration>\n"] as $file => $text) {
		if (!is_file("$dir/$file")) {
			file_put_contents("$dir/$file", $text);
		}
	}
	return $dir;
}

/** The key that signs each backup's file list: made here, never sent, never in a dump (SPEC section 12). */
function jagawp_backup_key(): string
{
	$key = get_option(JAGAWP_BACKUP_KEY_OPTION);
	if (!is_string($key) || !preg_match('/\A[0-9a-f]{64}\z/', $key)) {
		$key = bin2hex(random_bytes(32));
		update_option(JAGAWP_BACKUP_KEY_OPTION, $key, false);
	}
	return $key;
}

/** The signed file list as stored: the JSON body, a newline, its HMAC-SHA256 in hex, a newline. */
function jagawp_backup_sign(string $body, string $key): string
{
	return $body . "\n" . hash_hmac('sha256', $body, $key) . "\n";
}

/**
 * Whether a path under wp-content is left out of backups (and left alone by a restore). Every work folder of the
 * connector, not only the current one: a site restored from zero, or put back from elsewhere, may hold an older one.
 */
function jagawp_backup_skipped(string $relative, string $work): bool
{
	$parts = explode('/', $relative);
	if ($parts[0] === $work || preg_match('/\Ajagawp-work-[0-9a-f]{32}\z/', $parts[0]) || in_array($parts[0], JAGAWP_BACKUP_SKIP, true)
		|| str_starts_with($parts[0], 'backupwordpress')) {
		return true;
	}
	if ($parts[0] === 'uploads' && isset($parts[1])) {
		foreach (JAGAWP_BACKUP_SKIP_UPLOADS as $prefix) {
			if (str_starts_with($parts[1], $prefix)) {
				return true;
			}
		}
	}
	return false;
}

/** Reads a TSV file into rows (tabs and newlines never occur in the fields we write: paths with them are skipped). */
function jagawp_backup_tsv(string $file): Generator
{
	$handle = @fopen($file, 'rb');
	if (!$handle) {
		return;
	}
	while (($line = fgets($handle)) !== false) {
		$line = rtrim($line, "\n");
		if ($line !== '') {
			yield explode("\t", $line);
		}
	}
	fclose($handle);
}

function jagawp_backup_json(string $file, mixed $default): mixed
{
	$text = @file_get_contents($file);
	$value = $text === false ? null : json_decode($text, true);
	return $value ?? $default;
}

function jagawp_backup_save(string $file, mixed $value): void
{
	if (file_put_contents("$file.tmp", wp_json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)) === false || !rename("$file.tmp", $file)) {
		jagawp_fail('backup_space', 'Folder kerja backup tidak bisa ditulis. Periksa ruang disk situs.');
	}
}

/** Removes a folder and everything in it. */
function jagawp_backup_remove(string $dir): void
{
	if (!is_dir($dir)) {
		return;
	}
	$items = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
	foreach ($items as $item) {
		$item->isDir() && !$item->isLink() ? @rmdir($item->getPathname()) : @unlink($item->getPathname());
	}
	@rmdir($dir);
}

/**
 * One step of a backup. Args: `backup` (UUID), `index` (a presigned GET of the latest index, or null for a first
 * backup), `urls` ([{key, part?, url}] for items asked for before), `completed` (multipart keys the dashboard finished).
 * Answers the phase, progress, what needs a URL, multipart uploads whose parts are all in (`complete`), and at the end
 * `done` with the objects this backup uploaded.
 */
function jagawp_action_backup_step(array $args): array
{
	$backup = is_string($args['backup'] ?? null) ? $args['backup'] : '';
	if (!preg_match('/\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z/', $backup)) {
		jagawp_fail('bad_command');
	}
	@set_time_limit(120);
	$deadline = microtime(true) + JAGAWP_BACKUP_SECONDS;
	$work = jagawp_backup_work();
	$dir = "$work/$backup";
	$state_file = "$dir/state.json";
	if (!is_dir($dir)) {
		// A new backup: earlier ones that never finished leave nothing behind.
		foreach (glob("$work/*-*-*-*-*", GLOB_ONLYDIR) ?: [] as $old) {
			jagawp_backup_remove($old);
		}
		if (!wp_mkdir_p($dir)) {
			jagawp_fail('backup_space', 'Folder kerja backup tidak bisa dibuat di wp-content.');
		}
		jagawp_backup_save($state_file, ['phase' => 'list', 'started' => gmdate('c'), 'hash_line' => 0, 'pack_line' => 0, 'blob_line' => 0,
			'db' => ['table' => 0, 'last' => null, 'offset' => 0, 'part' => 0], 'files' => 0, 'bytes' => 0, 'db_bytes' => 0, 'new_bytes' => 0,
			'skipped' => [], 'uploaded' => [], 'db_parts' => [], 'complete' => [], 'changed' => []]);
	}
	$state = jagawp_backup_json($state_file, null);
	if (!is_array($state)) {
		jagawp_fail('backup_state', 'Catatan backup di situs rusak. Mulai backup baru.');
	}
	if ($state['phase'] === 'done') {
		return jagawp_backup_answer($state, []);
	}
	$items = jagawp_backup_json("$dir/items.json", []);
	foreach ((array) ($args['completed'] ?? []) as $key) {
		unset($state['complete'][$key]);
	}
	$urls = [];
	foreach ((array) ($args['urls'] ?? []) as $u) {
		if (is_array($u) && is_string($u['key'] ?? null) && is_string($u['url'] ?? null) && preg_match('#\Ahttps?://#', $u['url'])) {
			$urls[$u['key'] . '#' . (int) ($u['part'] ?? 0)] = $u['url'];
		}
	}
	jagawp_backup_upload($dir, $state, $items, $urls, $deadline);
	while (microtime(true) < $deadline && jagawp_backup_pending_bytes($items) < JAGAWP_BACKUP_PENDING) {
		$progressed = match ($state['phase']) {
			'list' => jagawp_backup_list($dir, $work, $state),
			'hash' => jagawp_backup_hash($dir, $state, $deadline),
			'diff' => jagawp_backup_diff($dir, $state, $items, is_string($args['index'] ?? null) ? $args['index'] : null),
			'pack' => jagawp_backup_pack($dir, $state, $items, $deadline),
			'db' => jagawp_backup_db($dir, $state, $items, $deadline),
			'manifest' => jagawp_backup_manifest($dir, $backup, $state, $items),
			default => false,
		};
		jagawp_backup_save($state_file, $state);
		jagawp_backup_save("$dir/items.json", $items);
		if (!$progressed) {
			break;
		}
	}
	if ($state['phase'] === 'upload' && !$items && !$state['complete']) {
		$state['phase'] = 'done';
		jagawp_backup_save($state_file, $state);
		$answer = jagawp_backup_answer($state, []);
		// Everything is in the bucket: the work files go, except the state, so a repeated call answers the same.
		foreach (glob("$dir/*") ?: [] as $file) {
			if (basename($file) !== 'state.json') {
				@unlink($file);
			}
		}
		return $answer;
	}
	jagawp_backup_save($state_file, $state);
	jagawp_backup_save("$dir/items.json", $items);
	return jagawp_backup_answer($state, $items);
}

function jagawp_backup_pending_bytes(array $items): int
{
	$bytes = 0;
	foreach ($items as $item) {
		$bytes += $item['size'];
	}
	return $bytes;
}

function jagawp_backup_answer(array $state, array $items): array
{
	$need = [];
	foreach ($items as $key => $item) {
		if (isset($item['parts'])) {
			foreach ($item['parts'] as $n => $part) {
				if (!isset($part['etag']) && count($need) < 100) {
					$need[] = ['key' => $key, 'part' => $n + 1, 'parts' => count($item['parts']), 'size' => $part['size'], 'md5' => $part['md5']];
				}
			}
		} elseif (count($need) < 100) {
			$need[] = ['key' => $key, 'size' => $item['size'], 'md5' => $item['md5']];
		}
	}
	$complete = [];
	foreach ($state['complete'] as $key => $etags) {
		$complete[] = ['key' => $key, 'etags' => $etags];
	}
	$answer = ['phase' => $state['phase'], 'files' => $state['files'], 'bytes' => $state['bytes'], 'hashed' => $state['hash_line'],
		'uploaded_bytes' => array_sum($state['uploaded']), 'need' => $need, 'complete' => $complete, 'done' => $state['phase'] === 'done'];
	if ($answer['done']) {
		$answer['objects'] = array_map(fn ($key, $size) => ['key' => $key, 'size' => $size], array_keys($state['uploaded']), array_values($state['uploaded']));
		$answer['db_bytes'] = $state['db_bytes'];
		$answer['new_bytes'] = $state['new_bytes'];
		$answer['skipped'] = array_slice($state['skipped'], 0, 20);
		$answer['skipped_count'] = count($state['skipped']);
	}
	return $answer;
}

/** Walks wp-content once, without following links, into list.tsv (path, size, mtime). */
function jagawp_backup_list(string $dir, string $work, array &$state): bool
{
	$out = fopen("$dir/list.tsv", 'wb');
	$base = strlen(WP_CONTENT_DIR) + 1;
	$name = basename($work);
	$walk = new RecursiveIteratorIterator(new RecursiveCallbackFilterIterator(
		new RecursiveDirectoryIterator(WP_CONTENT_DIR, FilesystemIterator::SKIP_DOTS | FilesystemIterator::UNIX_PATHS),
		fn (SplFileInfo $file) => !$file->isLink() && !jagawp_backup_skipped(substr($file->getPathname(), $base), $name),
	), RecursiveIteratorIterator::LEAVES_ONLY, RecursiveIteratorIterator::CATCH_GET_CHILD);
	$files = 0;
	$bytes = 0;
	foreach ($walk as $file) {
		$relative = substr($file->getPathname(), $base);
		if (!$file->isFile()) {
			continue;
		}
		if (preg_match('/[\t\n\r]/', $relative) || !$file->isReadable()) {
			$state['skipped'][] = $relative;
			continue;
		}
		fwrite($out, $relative . "\t" . $file->getSize() . "\t" . $file->getMTime() . "\n");
		$files++;
		$bytes += $file->getSize();
	}
	fclose($out);
	$state['files'] = $files;
	$state['bytes'] = $bytes;
	$state['phase'] = 'hash';
	return true;
}

/**
 * Hashes what changed since the last backup (by size and mtime, the cache in the work folder) into scan.tsv: path,
 * size, mtime, SHA-256, MD5. Resumes at `hash_line`.
 */
function jagawp_backup_hash(string $dir, array &$state, float $deadline): bool
{
	$cache_file = dirname($dir) . '/hashcache.tsv';
	$cache = [];
	foreach (jagawp_backup_tsv($cache_file) as $row) {
		if (count($row) === 5) {
			$cache[$row[0]] = $row;
		}
	}
	$out = fopen("$dir/scan.tsv", $state['hash_line'] ? 'ab' : 'wb');
	$line = 0;
	foreach (jagawp_backup_tsv("$dir/list.tsv") as [$path, $size, $mtime]) {
		if ($line++ < $state['hash_line']) {
			continue;
		}
		$hit = $cache[$path] ?? null;
		if ($hit && $hit[1] === $size && $hit[2] === $mtime) {
			$row = $hit;
		} else {
			$file = WP_CONTENT_DIR . '/' . $path;
			$sha = @hash_file('sha256', $file);
			$md5 = @hash_file('md5', $file);
			if ($sha === false || $md5 === false) {
				$state['skipped'][] = $path;
				$state['hash_line'] = $line;
				continue;
			}
			$row = [$path, $size, $mtime, $sha, $md5];
		}
		fwrite($out, implode("\t", $row) . "\n");
		$state['hash_line'] = $line;
		if (microtime(true) >= $deadline) {
			fclose($out);
			return false;
		}
	}
	fclose($out);
	copy("$dir/scan.tsv", "$cache_file.tmp") && rename("$cache_file.tmp", $cache_file);
	$state['phase'] = 'diff';
	return true;
}

/** Downloads a presigned URL into a file, or fails the step. */
function jagawp_backup_download(string $url, string $file): void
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
		jagawp_fail('backup_s3', $code ? "Penyimpanan menjawab HTTP $code saat mengunduh." : "Penyimpanan tidak bisa dihubungi dari situs: $error");
	}
}

/**
 * What the bucket already holds (the latest index), and from that what this backup uploads: files of 256 KB or more as
 * their own objects (blobs.tsv), smaller ones into packs (small.tsv). The same content twice is uploaded once.
 */
function jagawp_backup_diff(string $dir, array &$state, array &$items, ?string $index_url): bool
{
	$known = [];
	if ($index_url) {
		jagawp_backup_download($index_url, "$dir/old-index.json.gz");
		$index = json_decode((string) gzdecode((string) file_get_contents("$dir/old-index.json.gz")), true);
		if (!is_array($index['items'] ?? null)) {
			jagawp_fail('backup_state', 'Indeks backup sebelumnya di penyimpanan tidak terbaca.');
		}
		$known = $index['items'];
	}
	$blobs = fopen("$dir/blobs.tsv", 'wb');
	$small = fopen("$dir/small.tsv", 'wb');
	$queued = [];
	foreach (jagawp_backup_tsv("$dir/scan.tsv") as $row) {
		[$path, $size, , $sha] = $row;
		if (isset($known[$sha]) || isset($queued[$sha])) {
			continue;
		}
		$queued[$sha] = true;
		fwrite((int) $size >= JAGAWP_BACKUP_SMALL ? $blobs : $small, implode("\t", $row) . "\n");
	}
	fclose($blobs);
	fclose($small);
	jagawp_backup_save("$dir/index.json", $known);
	$state['phase'] = 'pack';
	return true;
}

/** Adds an index entry: where a content lives (key, offset, size). */
function jagawp_backup_index_add(string $dir, string $sha, string $key, int $offset, int $size): void
{
	file_put_contents("$dir/new-index.tsv", "$sha\t$key\t$offset\t$size\n", FILE_APPEND);
}

/**
 * Makes upload items: each new large file (in parts over 64 MB), then packs of new small files. The content packed is
 * hashed again as it is read; a file that changed since it was hashed is recorded with what was read.
 */
function jagawp_backup_pack(string $dir, array &$state, array &$items, float $deadline): bool
{
	$line = 0;
	foreach (jagawp_backup_tsv("$dir/blobs.tsv") as [$path, $size, , $sha, $md5]) {
		if ($line++ < $state['blob_line']) {
			continue;
		}
		$key = "blobs/$sha";
		$size = (int) $size;
		$item = ['file' => WP_CONTENT_DIR . '/' . $path, 'path' => $path, 'size' => $size, 'md5' => $md5, 'sha' => $sha, 'offset' => 0];
		if ($size > JAGAWP_BACKUP_MULTIPART) {
			$item['parts'] = [];
			$handle = fopen($item['file'], 'rb');
			for ($offset = 0; $offset < $size; $offset += JAGAWP_BACKUP_PART) {
				$length = min(JAGAWP_BACKUP_PART, $size - $offset);
				$item['parts'][] = ['offset' => $offset, 'size' => $length, 'md5' => md5((string) stream_get_contents($handle, $length, $offset))];
			}
			fclose($handle);
		}
		$items[$key] = $item;
		jagawp_backup_index_add($dir, $sha, $key, 0, $size);
		$state['new_bytes'] += $size;
		$state['blob_line'] = $line;
		if (microtime(true) >= $deadline || jagawp_backup_pending_bytes($items) >= JAGAWP_BACKUP_PENDING) {
			return false;
		}
	}
	$pack = null;
	$line = 0;
	foreach (jagawp_backup_tsv("$dir/small.tsv") as [$path, $size, $mtime, $sha]) {
		if ($line++ < $state['pack_line']) {
			continue;
		}
		$data = @file_get_contents(WP_CONTENT_DIR . '/' . $path);
		$state['pack_line'] = $line;
		if ($data === false) {
			$state['skipped'][] = $path;
			continue;
		}
		$read = hash('sha256', $data);
		if ($read !== $sha) {
			$state['changed'][$path] = [strlen($data), (int) $mtime, $read];
			$sha = $read;
		}
		if (!$pack) {
			$id = bin2hex(random_bytes(16));
			$pack = ['key' => "packs/$id", 'file' => "$dir/pack-$id", 'size' => 0, 'entries' => []];
		}
		file_put_contents($pack['file'], $data, FILE_APPEND);
		$pack['entries'][] = [$sha, $pack['size'], strlen($data)];
		$pack['size'] += strlen($data);
		if ($pack['size'] >= JAGAWP_BACKUP_PACK) {
			jagawp_backup_close_pack($dir, $state, $items, $pack);
			$pack = null;
			if (microtime(true) >= $deadline || jagawp_backup_pending_bytes($items) >= JAGAWP_BACKUP_PENDING) {
				return false;
			}
		}
	}
	if ($pack) {
		jagawp_backup_close_pack($dir, $state, $items, $pack);
	}
	$state['phase'] = 'db';
	return true;
}

function jagawp_backup_close_pack(string $dir, array &$state, array &$items, array $pack): void
{
	$items[$pack['key']] = ['file' => $pack['file'], 'size' => $pack['size'], 'md5' => md5_file($pack['file']), 'temp' => true];
	foreach ($pack['entries'] as [$sha, $offset, $size]) {
		jagawp_backup_index_add($dir, $sha, $pack['key'], $offset, $size);
	}
	$state['new_bytes'] += $pack['size'];
}

/** The database's tables of this WordPress (its prefix), and each one's single-column primary key if it has one. */
function jagawp_backup_tables(): array
{
	global $wpdb;
	$tables = [];
	foreach ($wpdb->get_col($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($wpdb->base_prefix) . '%')) as $table) {
		$keys = $wpdb->get_results("SHOW KEYS FROM `$table` WHERE Key_name = 'PRIMARY'");
		$tables[] = [$table, count($keys) === 1 ? $keys[0]->Column_name : null];
	}
	return $tables;
}

/** One value as SQL. Escaped by the database driver itself: wpdb's own escaping changes `%` (placeholder escape). */
function jagawp_backup_sql_value(mixed $value): string
{
	global $wpdb;
	if ($value === null) {
		return 'NULL';
	}
	return "'" . mysqli_real_escape_string($wpdb->dbh, (string) $value) . "'";
}

/**
 * Dumps the tables in parts (db-0001.sql.gz, ...): per table its CREATE TABLE, then INSERTs of 500 rows ordered by
 * the primary key. One statement per line (the driver escapes newlines). The connector's own options and transients
 * are left out. Resumes at the saved table and key.
 */
function jagawp_backup_db(string $dir, array &$state, array &$items, float $deadline): bool
{
	global $wpdb;
	$tables = jagawp_backup_tables();
	$db = &$state['db'];
	$options = $wpdb->options;
	$part = null;
	$written = 0;
	$open = function () use ($dir, &$db, &$part, &$written) {
		$db['part']++;
		$name = sprintf('db-%04d.sql.gz', $db['part']);
		$part = ['name' => $name, 'file' => "$dir/$name", 'gz' => gzopen("$dir/$name", 'wb6')];
		$written = 0;
	};
	$close = function () use (&$state, &$items, &$part, &$written) {
		gzclose($part['gz']);
		$state['db_parts'][] = [$part['name'], filesize($part['file']), hash_file('sha256', $part['file'])];
		$state['db_bytes'] += $written;
		$items['@db/' . $part['name']] = ['file' => $part['file'], 'size' => filesize($part['file']), 'md5' => md5_file($part['file']), 'temp' => true];
		$part = null;
	};
	while ($db['table'] < count($tables)) {
		[$table, $key] = $tables[$db['table']];
		if (!$part) {
			$open();
		}
		if ($db['last'] === null && $db['offset'] === 0) {
			$create = $wpdb->get_row("SHOW CREATE TABLE `$table`", ARRAY_N);
			if (!$create) {
				jagawp_fail('backup_db', "Tabel $table tidak bisa dibaca.");
			}
			$line = "DROP TABLE IF EXISTS `$table`;\n" . str_replace("\n", ' ', $create[1]) . ";\n";
			gzwrite($part['gz'], $line);
			$written += strlen($line);
		}
		$where = $table === $options ? "WHERE option_name NOT LIKE 'jagawp\\_%' AND option_name NOT LIKE '\\_transient\\_%' AND option_name NOT LIKE '\\_site\\_transient\\_%'" : '';
		while (true) {
			if ($key) {
				$after = $db['last'] === null ? '' : ($where ? ' AND ' : 'WHERE ') . "`$key` > " . jagawp_backup_sql_value($db['last']);
				$rows = $wpdb->get_results("SELECT * FROM `$table` $where$after ORDER BY `$key` LIMIT 500", ARRAY_A);
			} else {
				$rows = $wpdb->get_results("SELECT * FROM `$table` $where LIMIT 500 OFFSET {$db['offset']}", ARRAY_A);
			}
			if ($wpdb->last_error) {
				jagawp_fail('backup_db', "Tabel $table tidak bisa dibaca: {$wpdb->last_error}");
			}
			if (!$rows) {
				break;
			}
			$values = [];
			foreach ($rows as $row) {
				$values[] = '(' . implode(',', array_map('jagawp_backup_sql_value', $row)) . ')';
			}
			$line = "INSERT INTO `$table` VALUES " . implode(',', $values) . ";\n";
			gzwrite($part['gz'], $line);
			$written += strlen($line);
			$db['last'] = $key ? end($rows)[$key] : null;
			$db['offset'] += count($rows);
			if (count($rows) < 500) {
				break;
			}
			if ($written >= JAGAWP_BACKUP_DB_PART) {
				$close();
				$open();
			}
			if (microtime(true) >= $deadline || jagawp_backup_pending_bytes($items) >= JAGAWP_BACKUP_PENDING) {
				$close();
				return false;
			}
		}
		$db['table']++;
		$db['last'] = null;
		$db['offset'] = 0;
		if ($written >= JAGAWP_BACKUP_DB_PART) {
			$close();
		}
		if (microtime(true) >= $deadline || jagawp_backup_pending_bytes($items) >= JAGAWP_BACKUP_PENDING) {
			if ($part) {
				$close();
			}
			return false;
		}
	}
	if ($part) {
		$close();
	}
	$state['phase'] = 'manifest';
	return true;
}

/**
 * The backup's signed file list (manifest.json.gz) and the new index (index.json.gz): the latest index with what this
 * backup added. Then only the uploads are left.
 */
function jagawp_backup_manifest(string $dir, string $backup, array &$state, array &$items): bool
{
	global $wp_version, $wpdb;
	// The list is final only when every large file is in: one that changes before its upload gets a new hash.
	foreach ($items as $item) {
		if (empty($item['temp'])) {
			return false;
		}
	}
	$files = [];
	foreach (jagawp_backup_tsv("$dir/scan.tsv") as [$path, $size, $mtime, $sha]) {
		[$size, $mtime, $sha] = $state['changed'][$path] ?? [(int) $size, (int) $mtime, $sha];
		$files[] = [$path, (int) $size, (int) $mtime, $sha];
	}
	$connection = jagawp_connection();
	$body = wp_json_encode([
		'v' => 1,
		'backup' => $backup,
		'site' => (int) ($connection['site'] ?? 0),
		'created' => $state['started'],
		'home' => home_url(),
		'wp' => $wp_version,
		'prefix' => $wpdb->base_prefix,
		'files' => $files,
		'db' => array_map(fn ($p) => [$p[0], (int) $p[1], $p[2]], $state['db_parts']),
	], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
	$index = jagawp_backup_json("$dir/index.json", []);
	foreach (jagawp_backup_tsv("$dir/new-index.tsv") as [$sha, $key, $offset, $size]) {
		$index[$sha] = [$key, (int) $offset, (int) $size];
	}
	$outputs = [
		'manifest.json.gz' => gzencode(jagawp_backup_sign($body, jagawp_backup_key()), 6),
		'index.json.gz' => gzencode(wp_json_encode(['v' => 1, 'items' => (object) $index], JSON_UNESCAPED_SLASHES), 6),
	];
	foreach ($outputs as $name => $data) {
		file_put_contents("$dir/$name", $data);
		$items["@backup/$name"] = ['file' => "$dir/$name", 'size' => strlen($data), 'md5' => md5($data), 'temp' => true];
	}
	$state['phase'] = 'upload';
	return true;
}

/**
 * Uploads the items that have a URL, JAGAWP_BACKUP_PARALLEL at a time, streaming from disk. A part of a multipart upload
 * keeps the ETag S3 gives it. An upload S3 refuses keeps its item, to be asked for again; a large file that changed
 * since it was hashed is hashed again and asked for under its new key.
 */
function jagawp_backup_upload(string $dir, array &$state, array &$items, array $urls, float $deadline): void
{
	$queue = [];
	foreach ($items as $key => $item) {
		if (isset($item['parts'])) {
			foreach ($item['parts'] as $n => $part) {
				if (!isset($part['etag']) && isset($urls["$key#" . ($n + 1)])) {
					$queue[] = [$key, $n, $urls["$key#" . ($n + 1)], $part['offset'], $part['size'], $part['md5']];
				}
			}
		} elseif (isset($urls["$key#0"])) {
			$queue[] = [$key, null, $urls["$key#0"], 0, $item['size'], $item['md5']];
		}
	}
	if (!$queue) {
		return;
	}
	$multi = curl_multi_init();
	$running = [];
	$start = function (array $job) use ($multi, &$running, $items) {
		[$key, $part, $url, $offset, $size, $md5] = $job;
		$handle = fopen($items[$key]['file'], 'rb');
		if (!$handle) {
			return false;
		}
		fseek($handle, $offset);
		$ch = curl_init($url);
		$etag = '';
		curl_setopt_array($ch, [
			CURLOPT_UPLOAD => true,
			CURLOPT_INFILE => $handle,
			CURLOPT_INFILESIZE => $size,
			CURLOPT_HTTPHEADER => ['Content-MD5: ' . base64_encode(hex2bin($md5)), "Content-Length: $size", 'Expect:'],
			CURLOPT_RETURNTRANSFER => true,
			CURLOPT_TIMEOUT => 90,
			CURLOPT_HEADERFUNCTION => function ($ch, $header) use (&$etag) {
				if (stripos($header, 'etag:') === 0) {
					$etag = trim(substr($header, 5));
				}
				return strlen($header);
			},
		]);
		curl_multi_add_handle($multi, $ch);
		$running[(int) $ch] = ['ch' => $ch, 'handle' => $handle, 'job' => $job, 'etag' => &$etag];
		return true;
	};
	$problems = [];
	while ($queue || $running) {
		while ($queue && count($running) < JAGAWP_BACKUP_PARALLEL && microtime(true) < $deadline) {
			$job = array_shift($queue);
			if (!$start($job)) {
				$problems[] = $job[0];
			}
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
			$body = (string) curl_multi_getcontent($ch);
			curl_multi_remove_handle($multi, $ch);
			curl_close($ch);
			fclose($entry['handle']);
			[$key, $part] = $entry['job'];
			if ($code === 200) {
				jagawp_backup_uploaded($state, $items, $key, $part, $entry['etag']);
			} elseif ($code === 400 && str_contains($body, 'BadDigest') && empty($items[$key]['temp'])) {
				jagawp_backup_rehash($dir, $state, $items, $key);
			} else {
				$items[$key]['failures'] = ($items[$key]['failures'] ?? 0) + 1;
				if ($items[$key]['failures'] >= 3) {
					preg_match('#<Code>([^<]{1,100})</Code>#', $body, $found);
					jagawp_fail('backup_s3', $code ? "Penyimpanan menolak unggahan (HTTP $code" . (isset($found[1]) ? ", {$found[1]}" : '') . ').'
						: "Penyimpanan tidak bisa dihubungi dari situs: $error");
				}
			}
		}
	}
	curl_multi_close($multi);
	if ($problems) {
		jagawp_fail('backup_read', 'File tidak bisa dibaca saat diunggah: ' . implode(', ', array_slice($problems, 0, 3)));
	}
}

function jagawp_backup_uploaded(array &$state, array &$items, string $key, ?int $part, string $etag): void
{
	$item = $items[$key];
	if ($part !== null) {
		$items[$key]['parts'][$part]['etag'] = $etag;
		foreach ($items[$key]['parts'] as $p) {
			if (!isset($p['etag'])) {
				return;
			}
		}
		$state['complete'][$key] = array_column($items[$key]['parts'], 'etag');
	}
	// `@db/` and `@backup/` items belong to this backup's folder; the dashboard puts them there.
	$state['uploaded'][$key] = $item['size'];
	if (!empty($item['temp'])) {
		@unlink($item['file']);
	}
	unset($items[$key]);
}

/** A large file changed between hashing and upload: hash it again and queue it under its new key, twice at most. */
function jagawp_backup_rehash(string $dir, array &$state, array &$items, string $key): void
{
	$item = $items[$key];
	unset($items[$key]);
	$tries = ($item['rehashed'] ?? 0) + 1;
	if ($tries > 2) {
		jagawp_fail('backup_changing', "File terus berubah selama backup: {$item['path']}");
	}
	clearstatcache(true, $item['file']);
	$sha = hash_file('sha256', $item['file']);
	$size = filesize($item['file']);
	$state['changed'][$item['path']] = [$size, filemtime($item['file']), $sha];
	$state['new_bytes'] += $size - $item['size'];
	$new = ['file' => $item['file'], 'path' => $item['path'], 'size' => $size, 'md5' => hash_file('md5', $item['file']), 'sha' => $sha, 'offset' => 0, 'rehashed' => $tries];
	if ($size > JAGAWP_BACKUP_MULTIPART) {
		$new['parts'] = [];
		$handle = fopen($item['file'], 'rb');
		for ($offset = 0; $offset < $size; $offset += JAGAWP_BACKUP_PART) {
			$length = min(JAGAWP_BACKUP_PART, $size - $offset);
			$new['parts'][] = ['offset' => $offset, 'size' => $length, 'md5' => md5((string) stream_get_contents($handle, $length, $offset))];
		}
		fclose($handle);
	}
	$items["blobs/$sha"] = $new;
	jagawp_backup_index_add($dir, $sha, "blobs/$sha", 0, $size);
}
