Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.4.1
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.4.0.

Sebelumnya, halaman server menyarankan Perintah pemasangan baru untuk memperbarui agent lama. Jika dijalankan di terminal aplikasi, agent lama berhenti di tengah proses dan server terputus.

- Kini tersedia perintah pembaruan tanpa token: curl -fsSL alamat-aplikasi/install.sh | sudo sh -s update.
- Perintah itu hanya mengganti berkas agent; kredensial dan akses tetap sama. Boleh dijalankan lewat terminal aplikasi atau SSH, dan aman diulang.
- Perintah bertoken kini menolak berjalan di dalam terminal aplikasi sebelum mengubah apa pun atau memakai token.
- Saat memasang ulang lewat SSH atau konsol VPS, kredensial lama tetap aktif sampai agent baru tersambung. Jika berhenti di tengah proses, server tidak ikut terputus.
- Halaman server memisahkan Perbarui agent dari Pasang ulang agent dengan peringatan jelas.
- Untuk memulihkan server yang terputus, masuk lewat SSH atau konsol VPS, buat perintah dari menu Pasang ulang agent, lalu jalankan di sana. Akses dan riwayat sesi tetap ada.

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
