<?php
// Phase 5 design measurements: `list` prints files to upload (argv: count, min size, max size); `put` uploads the
// presigned list from stdin (argv: parallel) with cURL streaming each file, and prints timings and statuses.
$base = '/var/www/html/wp-content';
if ($argv[1] === 'list') {
  [$count, $min, $max] = [(int) $argv[2], (int) $argv[3], (int) $argv[4]];
  $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator("$base/uploads/jagawp-fixture", FilesystemIterator::SKIP_DOTS));
  $n = 0;
  foreach ($it as $f) {
    if (!$f->isFile() || $f->getSize() < $min || $f->getSize() > $max) continue;
    $p = $f->getPathname();
    echo substr($p, strlen($base) + 1), "\t", hash_file('sha256', $p), "\t", hash_file('md5', $p), "\t", $f->getSize(), "\n";
    if (++$n >= $count) break;
  }
  exit;
}
$list = json_decode(stream_get_contents(STDIN), true);
$parallel = (int) ($argv[2] ?? 1);
$t = microtime(true); $bytes = 0; $codes = []; $mh = curl_multi_init(); $queue = $list; $active = [];
$start = function (array $item) use ($base, $mh, &$active, &$bytes) {
  $file = "$base/" . $item['path']; $h = fopen($file, 'rb'); $size = filesize($file); $bytes += $size;
  $ch = curl_init($item['url']);
  $headers = ["Content-Length: $size"];
  foreach ($item['headers'] as $k => $v) $headers[] = "$k: $v";
  curl_setopt_array($ch, [CURLOPT_UPLOAD => true, CURLOPT_INFILE => $h, CURLOPT_INFILESIZE => $size, CURLOPT_HTTPHEADER => $headers, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 60]);
  curl_multi_add_handle($mh, $ch); $active[(int) $ch] = [$ch, $h];
};
while ($queue || $active) {
  while ($queue && count($active) < $parallel) $start(array_shift($queue));
  curl_multi_exec($mh, $running); curl_multi_select($mh, 0.05);
  while ($info = curl_multi_info_read($mh)) {
    $ch = $info['handle']; $code = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $codes[$code] = ($codes[$code] ?? 0) + 1;
    if ($code !== 200 && !isset($sample)) $sample = substr(curl_multi_getcontent($ch), 0, 300);
    fclose($active[(int) $ch][1]); curl_multi_remove_handle($mh, $ch); unset($active[(int) $ch]);
  }
}
$s = microtime(true) - $t;
echo json_encode(['files' => count($list), 'parallel' => $parallel, 's' => round($s, 2), 'mb' => round($bytes / 1048576, 1), 'mb_s' => round($bytes / 1048576 / $s, 1), 'files_s' => round(count($list) / $s), 'codes' => $codes, 'error_sample' => $sample ?? null]), "\n";
