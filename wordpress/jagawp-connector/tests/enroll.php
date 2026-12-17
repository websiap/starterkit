<?php
// Test helper for e2e.ts: enrols with the code in $args[0] as the user "admin", as the settings page does, and prints
// the result and the stored connection as JSON.

$result = jagawp_enroll($args[0] ?? '', get_user_by('login', 'admin'));
echo wp_json_encode([
	'ok' => $result === true,
	'error' => is_wp_error($result) ? $result->get_error_message() : null,
	'connection' => jagawp_connection(),
]);
