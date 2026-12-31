Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.5.0
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.4.1.

- Admin kini bisa menghapus satu sesi dari baris riwayat atau halaman pemutar rekaman.
- Admin juga bisa menghapus banyak sesi lewat tombol Hapus riwayat: semua, atau yang lebih lama dari 7, 30, atau 90 hari sejak sesi berakhir.
- Kedua pilihan ini juga tersedia di halaman Server yang dihapus.
- Sebelum menghapus, aplikasi meminta kata sandi dan menampilkan jumlah sesi yang pasti dari server.
- Sesi yang masih berjalan, bisa dilanjutkan, atau menunggu koneksi tidak pernah dihapus.
- Penghapusan dicatat di bagian Riwayat penghapusan dan tidak bisa dihapus dari aplikasi.
- Kartu server kini menampilkan ukuran terpakai dan total untuk RAM serta disk utama, bukan hanya persen.
- Agent di server tidak perlu diperbarui.

## 0.4.1
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.4.0.

Sebelumnya, petunjuk memperbarui agent lama bisa memutus server dari aplikasi kalau perintahnya dijalankan di terminal aplikasi ini. Itu sudah diperbaiki.

- Agent lama kini punya perintah pembaruan sendiri. Salin dari halaman server, lalu jalankan di terminal aplikasi ini atau lewat SSH. Terminal tertutup sebentar, lalu server tersambung lagi. Hak akses tidak berubah.
- Menu "Perintah pemasangan baru" sekarang bernama "Pasang ulang agent". Pakai hanya kalau agent rusak, terhapus, atau server dipindahkan.
- Perintah pasang ulang harus dijalankan lewat SSH atau konsol penyedia VPS. Di terminal aplikasi ini, perintahnya menolak berjalan dan tidak mengubah apa pun.
- Kalau pemasangan ulang berhenti di tengah jalan, server tetap tersambung.
- Kalau server Anda sudah telanjur terputus: masuk lewat SSH atau konsol penyedia VPS, pilih "Pasang ulang agent" di menu server itu, lalu jalankan perintahnya di sana. Hak akses dan riwayat sesi tetap ada.

## 0.4.0
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.3.2.

Akses lama yang sudah diberikan tetap memakai akun root. Agent baru (0.3.0) wajib dipasang ulang hanya di server yang memakai akun Linux biasa.

- Admin kini bisa memilih akun Linux biasa yang sudah ada di server atau akun root untuk tiap member di tab Akses.
- Pilihan pertama adalah akun Linux biasa. Akun root harus dipilih secara sengaja.
- Tab Akses menyediakan perintah untuk membuat akun biasa tanpa kata sandi login.
- Aplikasi tidak pernah membuat, mengubah, atau menghapus akun Linux di server.
- Mengubah akun member langsung menutup semua sesi terminal mereka yang berjalan atau bisa dilanjutkan.
- Aplikasi menolak membuka terminal akun biasa di agent lama agar tidak terbuka sebagai root.
- Tab Akses memberi peringatan bila akun termasuk grup yang mudah naik ke root seperti sudo atau docker.
- Nama akun tampil di kartu server, tab Akses, log perubahan, terminal, dan riwayat sesi.
- Admin kini bisa memperbarui agent langsung dari halaman server dengan tombol Perbarui agent.
- Tombol itu hanya muncul untuk agent versi 0.3.0 ke atas. Untuk mendapatkannya, jalankan perintah pemasangan manual sekali lagi di server. Ini tidak wajib bagi server yang tidak memakai akun biasa.

## 0.3.2
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.3.1.

Selesaikan dulu pekerjaan di semua terminal. Terminal di server dengan agent yang lebih lama dari 0.2.0, atau yang dibuka sebelum versi 0.3.1, ditutup saat aplikasi diperbarui.

Server, hak akses, riwayat sesi, rekaman, dan peringatan Anda tidak berubah. Agent di server tidak perlu diperbarui kalau sudah versi 0.2.0.

- Menambah admin, menjadikan seseorang admin, dan mengganti kata sandi admin di halaman Pengguna sekarang meminta kata sandi Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin. Aturan ini bisa dimatikan di Pengaturan, bagian Akun & Login. Mematikannya juga meminta kata sandi Anda.
- Salah mengisi kata sandi lama berkali-kali saat menggantinya sekarang dibatasi.
- Pencarian dan filter di tabel Pengguna tidak lagi saling membatalkan saat diubah dengan cepat. Tombol "Atur ulang" juga membersihkan teks pencarian yang belum selesai dikirim.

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
