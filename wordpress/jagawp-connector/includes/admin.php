<?php
// Pengaturan > Jagawp: paste the connection code, see the connection, turn maintenance mode off when the dashboard cannot,
// and allow a restore for an hour (a site restored from zero has no backup key; SPEC section 12).

if (!defined('ABSPATH')) {
	exit;
}

add_action('admin_menu', function () {
	add_options_page('Jagawp', 'Jagawp', 'manage_options', 'jagawp', 'jagawp_settings_page');
});

add_filter('plugin_action_links_' . plugin_basename(dirname(__DIR__) . '/jagawp-connector.php'), function (array $links) {
	array_unshift($links, sprintf('<a href="%s">Pengaturan</a>', esc_url(admin_url('options-general.php?page=jagawp'))));
	return $links;
});

function jagawp_settings_page(): void
{
	if (!current_user_can('manage_options')) {
		return;
	}
	$notice = null;
	if (isset($_POST['jagawp_code']) && check_admin_referer('jagawp_enroll')) {
		$result = jagawp_enroll((string) wp_unslash($_POST['jagawp_code']), wp_get_current_user());
		$notice = is_wp_error($result)
			? ['error', $result->get_error_message()]
			: ['success', 'Situs terhubung ke dashboard. Dashboard akan memeriksa koneksi dalam beberapa detik.'];
	}
	if (isset($_POST['jagawp_maintenance_off']) && check_admin_referer('jagawp_maintenance_off')) {
		jagawp_maintenance_off();
		$notice = ['success', 'Mode pemeliharaan dimatikan.'];
	}
	if (isset($_POST['jagawp_restore_allow']) && check_admin_referer('jagawp_restore_allow')) {
		$on = $_POST['jagawp_restore_allow'] === '1';
		jagawp_restore_allow($on);
		$notice = ['success', $on ? 'Pemulihan diizinkan selama satu jam.' : 'Izin pemulihan dimatikan.'];
	}
	$connection = jagawp_connection();
	$allowed = jagawp_restore_allowed_until();
	?>
	<div class="wrap">
		<h1>Jagawp</h1>
		<?php if ($notice) : ?>
			<div class="notice notice-<?php echo esc_attr($notice[0]); ?>"><p><?php echo esc_html($notice[1]); ?></p></div>
		<?php endif; ?>

		<?php if (is_multisite()) : ?>
			<p>Jagawp tidak mendukung WordPress multisite.</p>
		<?php else : ?>
			<?php if ($connection) : ?>
				<table class="form-table" role="presentation">
					<tr><th scope="row">Dashboard</th><td><code><?php echo esc_html($connection['dashboard']); ?></code></td></tr>
					<tr><th scope="row">Dihubungkan oleh</th><td><?php echo esc_html($connection['user']); ?></td></tr>
					<tr><th scope="row">Sejak</th><td><?php echo esc_html(wp_date(get_option('date_format') . ' ' . get_option('time_format'), strtotime($connection['connected_at']))); ?></td></tr>
				</table>
				<h2>Hubungkan ulang</h2>
				<p>Tempel kode baru dari <strong>Hubungkan ulang</strong> di dashboard. Kunci lama berhenti berlaku setelah kode baru diterima.</p>
			<?php else : ?>
				<p>Situs ini belum terhubung. Di dashboard Jagawp, tekan <strong>Tambah situs</strong>, lalu tempel kode koneksinya di sini.</p>
			<?php endif; ?>
			<form method="post">
				<?php wp_nonce_field('jagawp_enroll'); ?>
				<p>
					<label for="jagawp-code" class="screen-reader-text">Kode koneksi</label>
					<textarea id="jagawp-code" name="jagawp_code" class="large-text code" rows="4" required autocomplete="off" spellcheck="false" placeholder="jagawp1.…"></textarea>
				</p>
				<?php submit_button($connection ? 'Hubungkan ulang' : 'Hubungkan'); ?>
			</form>
			<?php if (jagawp_maintenance()['on']) : ?>
				<h2>Mode pemeliharaan</h2>
				<p>Mode pemeliharaan sedang menyala: pengunjung melihat pesan pemeliharaan, administrator yang login melihat situs. Biasanya dimatikan dari dashboard Jagawp.</p>
				<form method="post">
					<?php wp_nonce_field('jagawp_maintenance_off'); ?>
					<input type="hidden" name="jagawp_maintenance_off" value="1">
					<?php submit_button('Matikan mode pemeliharaan', 'secondary', 'submit', false); ?>
				</form>
			<?php endif; ?>
			<?php if ($connection) : ?>
				<h2>Izinkan pemulihan</h2>
				<?php if ($allowed) : ?>
					<p>Pemulihan diizinkan sampai <?php echo esc_html(wp_date(get_option('time_format'), $allowed)); ?>. Setelah itu, atau setelah satu pemulihan selesai, izin ini mati sendiri.</p>
				<?php else : ?>
					<p>Dashboard hanya bisa memulihkan backup yang ditandatangani situs ini. Untuk situs yang dipasang ulang dari nol, nyalakan izin ini lalu mulai pemulihan dari dashboard dalam satu jam. Isi setiap file tetap diperiksa.</p>
				<?php endif; ?>
				<form method="post">
					<?php wp_nonce_field('jagawp_restore_allow'); ?>
					<input type="hidden" name="jagawp_restore_allow" value="<?php echo $allowed ? '0' : '1'; ?>">
					<?php submit_button($allowed ? 'Matikan izin pemulihan' : 'Izinkan pemulihan selama 1 jam', 'secondary', 'submit', false); ?>
				</form>
			<?php endif; ?>
		<?php endif; ?>
	</div>
	<?php
}
