Release notes for the installer, newest first (format: scripts/lib/release-notes.ts).

## 0.2.2
Penting: versi ini memperbaiki kesalahan yang bisa menghapus atau menimpa semua baris. Sebaiknya segera perbarui, terutama kalau program Anda memakai izin ubah atau hapus.

Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu dari menu Backup. Backup itu tidak berisi spreadsheet Anda.

Alamat API, kunci, dan izin tetap sama.

Yang diperbaiki:
- Ubah atau hapus dengan nama kolom yang salah sekarang ditolak (404, "Column not found") dan tidak mengubah apa pun. Dulu, kalau nilainya "undefined", semua baris bisa terhapus atau tertimpa.
- Sel kosong tidak lagi dianggap cocok dengan kata "null" atau "undefined".
- Beberapa program yang menulis ke spreadsheet yang sama lewat aplikasi ini sekarang bergiliran, jadi tidak saling menggeser baris.
- Urutan angka dengan cast_numbers sekarang benar: 9 sebelum 10.

Yang perlu Anda tahu:
- Kalau seseorang menambah, menghapus, atau mengurutkan baris di Google Sheets tepat saat program menulis, baris yang salah masih bisa kena. Google tidak menyediakan cara untuk mencegahnya sepenuhnya. Hindari mengedit saat program sedang mengubah atau menghapus.
- Mengubah dan menghapus baris bisa memakai satu pembacaan Google lebih banyak dari sebelumnya.

Perubahan lain:
- Huruf di halaman aplikasi tidak lagi diambil dari Google Fonts.
- Di HP, menu samping menutup setelah Anda memilih halaman.
- Admin bisa mengubah nama tampilan pengguna lain.
- Ada bagian Email (SMTP) di Pengaturan. SheetAPI belum memakainya, jadi biarkan mati.
