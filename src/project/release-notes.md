Release notes of UrunJawab, newest first. The installer catalog shows the section of each version as plain text
(`scripts/lib/release-notes.ts`): simple Indonesian, what to do before upgrading first. Text above the first version is ignored.

## 0.1.3

Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.2.

Perbaikan jumlah notifikasi dan tampilan:
- Angka notifikasi belum dibaca sekarang selalu sama dengan isi halaman Notifikasi.
- Tulisan atau komentar yang dihapus tidak lagi ikut dihitung.
- Kalau moderator memulihkan tulisan, notifikasinya kembali muncul dan kembali dihitung.
- Notifikasi yang sedang tersembunyi tidak ikut ditandai sudah dibaca saat kamu membuka Notifikasi. Saat tulisannya dipulihkan, notifikasi itu tetap tampil sebagai belum dibaca.
- Teks pada halaman Pengguna, Pengaturan, Panduan login Google, serta halaman masuk dan daftar sekarang memakai kata Anggota, bukan member.
- Halaman dengan menu samping tidak lagi melebar melebihi layar saat isinya lebar.

## 0.1.2

Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.1.

Data pribadi di versi lama:
- Admin dan moderator bisa menghapus satu versi lama sebuah tulisan untuk selamanya. Buka Riwayat di bawah tulisannya, lalu tekan "Hapus versi ini". Gunanya misalnya kalau ada nomor telepon yang sudah disunting tetapi masih terbaca di riwayat.
- Isinya benar-benar hilang dari database. Yang tersisa hanya catatan siapa yang menghapus dan kapan.
- Penulis tidak bisa menghapusnya sendiri. Di halaman Riwayat sekarang ada tombol untuk memintanya ke moderator.

Hapus permanen:
- Pertanyaan, jawaban, dan komentar yang sudah dihapus bisa dihapus permanen oleh admin dan moderator, di tab Dihapus. Ini tidak bisa dibatalkan.
- Komentar di bawah tulisan itu ikut hilang. Jawaban orang lain tetap tersimpan, tetapi tidak tayang.

File backup yang dibuat sebelum penghapusan masih memuat teksnya. Hapus juga file itu kalau perlu.

Komunitas yang masih kosong:
- Anggota bisa bertanya tanpa tag selama belum ada tag sama sekali. Sebelumnya pertanyaan pertama tidak bisa dikirim.
- Ringkasan mengingatkan admin untuk membuat tag pertama.

Memulihkan tulisan:
- Tulisan yang dulu ditolak atau masih menunggu tidak lagi langsung tayang saat dipulihkan. Statusnya kembali seperti sebelum dihapus.
- Tulisan yang dihapus sebelum pembaruan ini masuk ke antrean dulu saat dipulihkan, jadi perlu disetujui sekali lagi.

Yang juga berubah:
- Ringkasan menjelaskan dengan tepat apa yang kurang agar anggota bisa mendaftar dengan Google.
- Admin mengisi kata sandinya sendiri saat mengubah akun admin. Ini bisa dimatikan di Pengaturan.
- Peran "member" sekarang tampil sebagai "Anggota".
