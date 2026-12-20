#!/usr/bin/env bash
# Fills the local WordPress with a site the size of a large real one, for the backup measurements (phase 5 design):
# about 20,000 files and 1 GB under wp-content/uploads/jagawp-fixture, and about 200 MB of posts.
#   fixture.sh        make it (idempotent: skips what exists)
#   fixture.sh clean  remove it
set -euo pipefail
cd "$(dirname "$0")/.."
compose() { docker compose -f compose.yaml "$@"; }
dir=/var/www/html/wp-content/uploads/jagawp-fixture

if [ "${1:-}" = clean ]; then
  compose exec -T wordpress rm -rf "$dir"
  compose exec -T db mariadb -uwordpress -pwordpress wordpress -e "DELETE FROM wp_posts WHERE post_name LIKE 'jagawp-fixture-%'"
  exit 0
fi

# Files: 18,000 small text files (plugin and theme code, 1 to 40 KB), 1,800 images (50 to 400 KB), 40 big ones (5 to 20 MB).
compose exec -T -u 33:33 wordpress php -r '
$dir = $argv[1];
if (is_dir($dir)) { echo "files exist\n"; exit; }
mt_srand(42);
$words = explode(" ", "function return array if else foreach wp_enqueue_script add_action apply_filters esc_html get_option this that the");
$text = function (int $size) use ($words): string { $out = ""; while (strlen($out) < $size) { $out .= $words[mt_rand(0, count($words) - 1)] . (mt_rand(0, 9) ? " " : "\n"); } return substr($out, 0, $size); };
for ($i = 0; $i < 18000; $i++) { $d = sprintf("%s/code/p%02d/d%03d", $dir, $i % 60, intdiv($i, 60) % 40); @mkdir($d, 0755, true); file_put_contents("$d/f$i.php", $text(mt_rand(1024, 40960))); }
for ($i = 0; $i < 1800; $i++) { $d = sprintf("%s/img/%04d/%02d", $dir, 2020 + $i % 6, $i % 12 + 1); @mkdir($d, 0755, true); file_put_contents("$d/i$i.jpg", random_bytes(mt_rand(50, 400) * 1024)); }
for ($i = 0; $i < 40; $i++) { @mkdir("$dir/big", 0755, true); $h = fopen("$dir/big/v$i.mp4", "w"); $n = mt_rand(5, 20); for ($k = 0; $k < $n; $k++) fwrite($h, random_bytes(1048576)); fclose($h); }
echo "files made\n";
' "$dir"

# Posts: 20,000 of about 10 KB each.
have=$(compose exec -T db mariadb -N -uwordpress -pwordpress wordpress -e "SELECT COUNT(*) FROM wp_posts WHERE post_name LIKE 'jagawp-fixture-%'")
if [ "$have" -lt 20000 ]; then
  compose exec -T db mariadb -uwordpress -pwordpress wordpress -e "
    SET SESSION max_recursive_iterations = 30000;
    INSERT INTO wp_posts (post_author, post_date, post_date_gmt, post_content, post_title, post_excerpt, post_status, post_name, to_ping, pinged, post_modified, post_modified_gmt, post_content_filtered, post_type)
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 20000)
    SELECT 1, NOW(), UTC_TIMESTAMP(), REPEAT(CONCAT('Lorem ipsum ', MD5(i), ' dolor sit amet. '), 180), CONCAT('Fixture ', i), '', 'publish', CONCAT('jagawp-fixture-', i), '', '', NOW(), UTC_TIMESTAMP(), '', 'post' FROM n;
  "
fi
compose exec -T wordpress du -sh "$dir"
compose exec -T db mariadb -uwordpress -pwordpress wordpress -e "SELECT ROUND(SUM(data_length + index_length) / 1048576) AS mb FROM information_schema.tables WHERE table_schema = 'wordpress'"
