Release notes of CF Manager, newest first. The installer catalog shows the section of each version as plain text
(`scripts/lib/release-notes.ts`): simple Indonesian, what to do before upgrading first. Text above the first version is ignored.

## 0.4.3

Perbaikan kotak pencarian di Ringkasan, DNS, Tunnel, Workers, Analytics, dan Aktivitas:
- Huruf tidak lagi hilang dan kursor tidak lagi meloncat saat Anda mengetik atau menghapus dengan cepat.
- Hasil dicari setelah Anda berhenti mengetik sebentar, jadi halaman tidak tersendat di setiap huruf.
- Mengubah filter tepat setelah mengetik tidak lagi membatalkan pencarian, dan pencarian tidak membatalkan filter.
- Tombol × dan Atur ulang langsung mengosongkan kotak pencarian.

Kotak pencarian di daftar token dan di daftar record sebuah domain ikut memakai cara yang sama.

## 0.4.2

Sebelum memperbarui:
- Unduh backup dari menu Backup. Setelah diperbarui, aplikasi tidak bisa kembali ke versi lama.
- Simpan juga CF_TOKEN_KEY (ada di kit pemulihan) di tempat terpisah. Tanpa kunci itu, token Cloudflare di dalam backup tidak bisa dibaca.

Perbaikan penting:
- Mengarahkan hostname yang sudah punya record A atau AAAA ke tunnel tidak lagi menghapus record lama lebih dulu. Record lama dan baru ditukar sekaligus. Kalau gagal, record lama tetap ada, jadi situs tidak mati.
- Kalau perubahan DNS dari halaman Tunnel gagal, aplikasi memeriksa ulang ke Cloudflare dan memberi tahu keadaan record sekarang. Catatan di Aktivitas ikut sesuai.
- Ekspor token sekarang meminta kata sandi Anda lagi. Admin yang hanya masuk dengan Google perlu membuat kata sandi dulu lewat Reset kata sandi di halaman Pengguna.
- Halaman Backup menjelaskan bahwa token di dalam file hanya bisa dibaca dengan CF_TOKEN_KEY.

Yang juga berubah:
- Huruf tampilan diambil dari aplikasi sendiri, tidak lagi dari Google.
- Di HP, menu tertutup sendiri setelah salah satu tautannya dipilih.
- Pemberitahuan muncul di kanan atas.
- Kalau koneksi internet putus, pesannya tampil dalam bahasa Indonesia.
- Kalau login diatur hanya dengan Google, admin bisa menambah pengguna lewat email Google-nya.
