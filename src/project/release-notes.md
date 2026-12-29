Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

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
