<?php
// TC-06: the connector accepts what src/features/sites/protocol.ts makes (shared vectors in vectors.json).
// Run inside WordPress: bash wordpress/dev/wp.sh cli eval-file wp-content/plugins/jagawp-connector/tests/vectors.php

$v = json_decode(file_get_contents(__DIR__ . '/vectors.json'), true);
$failed = 0;
$check = function (string $name, bool $ok) use (&$failed) {
	echo ($ok ? 'PASS ' : 'FAIL ') . $name . "\n";
	$failed += $ok ? 0 : 1;
};

$check('signature from WebCrypto verifies', jagawp_verify($v['payload'], $v['sig'], $v['publicKey']));
$check('altered payload is refused', !jagawp_verify(str_replace('ping', 'pong', $v['payload']), $v['sig'], $v['publicKey']));
$check('bad base64 signature is refused', !jagawp_verify($v['payload'], '***', $v['publicKey']));

$code = jagawp_parse_code($v['codeText']);
$check('connection code parses', $code === [
	'dashboard' => $v['code']['dashboard'],
	'site' => $v['code']['site'],
	'key' => $v['code']['publicKey'],
	'token' => $v['code']['token'],
]);
$check('code with surrounding spaces parses', jagawp_parse_code("  {$v['codeText']}\n") !== null);
$check('truncated code is refused', jagawp_parse_code(substr($v['codeText'], 0, -10)) === null);
$check('other prefix is refused', jagawp_parse_code('jagawp2.' . substr($v['codeText'], 8)) === null);

$connection = ['site' => $v['code']['site'], 'key' => $v['publicKey']];
$now = $v['command']['exp'] - 100;
$run = fn (?array $conn = null, ?string $payload = null, int $at = 0, array $actions = ['ping']) =>
	jagawp_check_command($conn, $payload ?? $v['payload'], $v['sig'], $actions, $at ?: $now);
$check('command is accepted', $run($connection)[0] === $v['command']);
$check('not connected', $run(null)[1] === 'not_connected');
$check('other site', $run(['site' => 7] + $connection)[1] === 'site');
$check('expired', $run($connection, null, $v['command']['exp'] + 1)[1] === 'expired');
$check('expiry too far ahead', $run($connection, null, $v['command']['exp'] - 601)[1] === 'expired');
$check('unknown action', $run($connection, null, 0, ['state'])[1] === 'action');
$check('altered payload', $run($connection, str_replace('42', '43', $v['payload']))[1] === 'signature');

// Backups: the signed file list (includes/backup.php) as src/features/sitebackup/run.ts reads it.
$check('a backup manifest is signed as the vector says', jagawp_backup_sign($v['backup']['body'], $v['backup']['key']) === $v['backup']['manifest']);

// Articles: the blocks src/features/siteposts/blocks.ts makes pass, and nothing else does (TC-57, TC-59).
foreach ($v['articles']['documents'] as $example) {
	$check('blocks are accepted: ' . $example['name'], jagawp_check_blocks($example['blocks']));
}
foreach ($v['articles']['refused'] as $example) {
	$check('blocks are refused: ' . $example['name'], !jagawp_check_blocks($example['content']));
}

echo $failed ? "{$failed} failed\n" : "all passed\n";
exit($failed ? 1 : 0);
