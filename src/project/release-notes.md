Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.3.2
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.3.1.

Server, hak akses, riwayat sesi, rekaman, dan peringatan Anda tidak berubah. Jika ada server dengan agent lebih lama dari 0.2.0, selesaikan pekerjaan di semua terminalnya dulu karena terminal itu ditutup saat aplikasi diperbarui. Terminal di server dengan agent 0.2.0 tetap berjalan dan tersambung lagi setelah pembaruan.

- Menambah admin, menjadikan seseorang admin, dan mengganti kata sandi admin di halaman Pengguna sekarang meminta kata sandi Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin. Aturan ini bisa dimatikan di Pengaturan, bagian Akun & Login. Mematikan aturan ini juga meminta kata sandi Anda.
- Salah mengisi kata sandi lama berkali-kali saat menggantinya sekarang dibatasi.
- Pencarian dan filter di tabel Pengguna tidak lagi saling membatalkan saat diubah dengan cepat.
- Tombol Atur ulang di tabel Pengguna sekarang ikut mengosongkan kotak pencarian.

Agent di server tidak perlu diperbarui kalau sudah versi 0.2.0.

## 0.3.1
Sebelum memperbarui:
- Unduh backup dulu. Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya.
- Selesaikan pekerjaan di semua terminal. Terminal yang masih terbuka ditutup saat aplikasi diperbarui.

Perbaikan keamanan:
- Terminal sekarang langsung ditutup saat pemakainya kehilangan hak: akun dinonaktifkan atau dihapus, kata sandi diganti atau direset, peran diubah, atau keluar dari aplikasi. Dulu terminal yang sudah terbuka tetap bisa dipakai sampai 30 menit tanpa ketikan, paling lama 8 jam.
- Ini juga berlaku untuk terminal yang sedang menunggu koneksi. Terminal itu tidak bisa dilanjutkan lagi.
- Jadi, kalau Anda keluar atau mengganti kata sandi sendiri, terminal Anda ikut ditutup.

Yang baru:
- Riwayat sesi dan rekaman dari server yang sudah dihapus bisa dibuka lagi oleh admin, sampai 90 hari setelah sesi berakhir. Buka halaman Server, lalu "Server yang dihapus". Server yang dihapus sebelum pembaruan ini juga ikut.
- Halaman Backup memberi tahu bahwa berkas seperti rekaman terminal tidak ikut di dalam backup.
- Di HP, menu samping menutup sendiri setelah Anda memilih halaman.
- Huruf dimuat dari aplikasi sendiri, tidak lagi dari Google.

Agent di server tidak perlu diperbarui kalau sudah versi 0.2.0. Server dengan agent yang lebih lama ditandai "Agent perlu diperbarui".
