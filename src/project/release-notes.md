Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.1.1
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.0.

Versi ini menjaga pekerjaan organisasi saat sebuah akun dihapus.

- Dulu, menghapus akun ikut menghapus alur kerja, halaman SOP, komentar, jadwal, dan formulir publik yang dibuat akun itu. Sekarang akun yang masih punya pekerjaan organisasi tidak bisa dihapus. Aplikasi menyebutkan pekerjaannya dan menyarankan "Nonaktifkan": orangnya tidak bisa masuk lagi, dan semua pekerjaannya tetap ada. Pekerjaan yang sudah terhapus di versi lama tidak bisa dikembalikan oleh pembaruan ini.
- Jadwal, formulir publik, tautan, dan pemicu berhenti selama akun pembuatnya nonaktif. Untuk melanjutkannya, simpan atau buat ulang dengan akun lain.
- File yang diganti dengan file baru kini dihapus dari penyimpanan, jadi tempatnya tidak habis oleh file lama. File lama tetap disimpan bila masih dipakai di eksekusi, versi alur kerja, halaman SOP, atau komentar, atau bila sudah ikut dalam tugas yang selesai atau diputuskan.
- Tulisan di layar dan pesan kesalahan kini memakai bahasa sehari-hari. Beberapa nama berubah: "field" menjadi "isian", "widget" menjadi "blok", "Stop Task" menjadi "tugas penghenti", dan tab "Logika" menjadi "Aturan".
- Nama peran juga berubah: Builder menjadi Penyusun, User menjadi Anggota, dan Guest menjadi Tamu. Hak aksesnya tetap sama.
- Menu "Pustaka" kini ditandai saat Anda menyusun alur kerja. Dulu yang ditandai "Tugas Saya". Tautan lama ke alur kerja tetap bisa dibuka.
