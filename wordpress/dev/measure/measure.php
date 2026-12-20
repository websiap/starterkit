<?php
// Phase 5 design measurements inside the local WordPress container: scan, hashing, packing counts, and a chunked
// database dump. Run: docker compose -f compose.yaml exec -T -u 33:33 wordpress php < measure/measure.php
require '/var/www/html/wp-load.php';
$out = [];
$t = microtime(true);
$files = [];
$it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator(WP_CONTENT_DIR, FilesystemIterator::SKIP_DOTS));
foreach ($it as $f) { if ($f->isFile()) $files[substr($f->getPathname(), strlen(WP_CONTENT_DIR) + 1)] = [$f->getSize(), $f->getMTime()]; }
$out['scan_s'] = round(microtime(true) - $t, 2);
$out['files'] = count($files);
$out['bytes_mb'] = round(array_sum(array_column($files, 0)) / 1048576);
$out['scan_mem_mb'] = round(memory_get_peak_usage() / 1048576, 1);
$list = json_encode(array_map(fn ($p, $v) => [$p, $v[0], $v[1], str_repeat('a', 64)], array_keys($files), $files));
$out['manifest_json_mb'] = round(strlen($list) / 1048576, 1);
$out['manifest_gz_mb'] = round(strlen(gzencode($list, 6)) / 1048576, 1);
unset($list);
$t = microtime(true);
foreach ($files as $p => $v) hash_file('sha256', WP_CONTENT_DIR . '/' . $p);
$out['sha256_s'] = round(microtime(true) - $t, 2);
$t = microtime(true);
foreach ($files as $p => $v) hash_file('md5', WP_CONTENT_DIR . '/' . $p);
$out['md5_s'] = round(microtime(true) - $t, 2);
foreach ([64, 256, 1024] as $kb) {
  $small = array_filter($files, fn ($v) => $v[0] < $kb * 1024);
  $out["under_{$kb}k"] = [count($small), round(array_sum(array_column($small, 0)) / 1048576)];
}
// Packs of 16 MiB made of files under 256 KB, and the objects left: the PUT count for a first backup.
$small = array_filter($files, fn ($v) => $v[0] < 262144);
$out['packs_16m'] = (int) ceil(array_sum(array_column($small, 0)) / 16777216);
$out['puts_single'] = count($files);
$out['puts_packed'] = $out['packs_16m'] + count($files) - count($small);
// Packing speed: gzip-free tar-like concatenation of one pack's worth of small files to a temp file.
$t = microtime(true); $h = fopen(sys_get_temp_dir() . '/pack.bin', 'w'); $n = 0; $size = 0;
foreach ($small as $p => $v) { $size += fwrite($h, file_get_contents(WP_CONTENT_DIR . '/' . $p)); $n++; if ($size >= 16777216) break; }
fclose($h);
$out['pack_one_s'] = round(microtime(true) - $t, 3); $out['pack_one_files'] = $n;
// Dump: rows of every table in chunks of 500 by primary key, as INSERT statements, gzipped.
global $wpdb;
$t = microtime(true); $gz = gzopen(sys_get_temp_dir() . '/dump.sql.gz', 'wb6'); $rows = 0; $raw = 0;
foreach ($wpdb->get_col('SHOW TABLES') as $table) {
  $create = $wpdb->get_row("SHOW CREATE TABLE `$table`", ARRAY_N)[1];
  gzwrite($gz, "$create;\n");
  $pk = $wpdb->get_results("SHOW KEYS FROM `$table` WHERE Key_name = 'PRIMARY'");
  $col = count($pk) === 1 ? $pk[0]->Column_name : null;
  $last = null; $offset = 0;
  while (true) {
    $sql = $col ? ($last === null ? "SELECT * FROM `$table` ORDER BY `$col` LIMIT 500" : $wpdb->prepare("SELECT * FROM `$table` WHERE `$col` > %s ORDER BY `$col` LIMIT 500", $last)) : "SELECT * FROM `$table` LIMIT 500 OFFSET $offset";
    $chunk = $wpdb->get_results($sql, ARRAY_A);
    if (!$chunk) break;
    $values = [];
    foreach ($chunk as $row) { $values[] = '(' . implode(',', array_map(fn ($v) => $v === null ? 'NULL' : "'" . esc_sql($v) . "'", $row)) . ')'; }
    $line = "INSERT INTO `$table` VALUES " . implode(',', $values) . ";\n"; $raw += strlen($line);
    gzwrite($gz, $line); $rows += count($chunk);
    $last = $col ? end($chunk)[$col] : null; $offset += 500;
    if (count($chunk) < 500) break;
  }
}
gzclose($gz);
$out['dump_s'] = round(microtime(true) - $t, 2); $out['dump_rows'] = $rows;
$out['dump_raw_mb'] = round($raw / 1048576); $out['dump_gz_mb'] = round(filesize(sys_get_temp_dir() . '/dump.sql.gz') / 1048576, 1);
$out['peak_mem_mb'] = round(memory_get_peak_usage() / 1048576, 1);
echo json_encode($out, JSON_PRETTY_PRINT), "\n";
