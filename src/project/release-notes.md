Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.8.4
- Salah mengisi kata sandi berkali-kali saat membuat data contoh atau Reset sekarang dibatasi. Setelah lima kali salah, tunggu sebentar atau masuk lagi. Pemilik akun tidak terkunci.
- Akun Bendahara yang masuk dengan Google dan belum punya kata sandi sekarang melihat cara memasangnya, bukan pesan kata sandi salah.
- Teks di halaman Pengguna, Pengaturan, Backup, dan halaman masuk sekarang memakai kata Bendahara dan Pengguna, bukan admin dan member.
- Halaman yang isinya lebar tidak lagi membuat seluruh layar ikut bergeser ke samping.

## 0.8.3
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.8.2.

Tagihan, pembayaran, tabungan, beasiswa, laporan, bukti transfer, dan akun wali tidak berubah.

- Menambah Bendahara, menjadikan seseorang Bendahara, dan mengganti kata sandi Bendahara di halaman Pengguna sekarang meminta kata sandi Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun Bendahara. Aturan ini bisa dimatikan di Pengaturan, bagian Akun & Login. Mematikan aturan ini juga meminta kata sandi Anda sendiri.
- Salah mengisi kata sandi lama berkali-kali saat menggantinya sekarang dibatasi.
- Pencarian dan filter di halaman Siswa & tagihan, Transaksi, Verifikasi transfer, Beasiswa, Log audit, dan Pengguna tidak lagi saling membatalkan saat diubah dengan cepat. Tombol Atur ulang juga ikut mengosongkan teks pencarian yang belum sempat dikirim.

## 0.8.2
Sebelum memperbarui, unduh backup dulu dari menu Backup. Setelah diperbarui, aplikasi tidak bisa kembali ke versi sebelumnya.

Versi ini memperbaiki kotak pencarian dan merapikan beberapa hal kecil. Data siswa, tagihan, pembayaran, dan tabungan tidak berubah.

- Kotak "Cari nama atau NIS" di Laporan, bagian Tabungan, tidak lagi menghilangkan huruf saat Anda mengetik atau menghapus dengan cepat. Memilih kelompok tepat setelah mengetik juga tidak lagi menghapus pencarian.
- Kotak pencarian di halaman lain yang berupa tabel, misalnya Siswa & tagihan dan Transaksi, juga tidak lagi menghilangkan spasi atau huruf yang sedang diketik.
- Di halaman Pengguna, Bendahara bisa mengubah nama tampilan sebuah akun lewat "Ubah nama", dan bisa langsung mengisi nama saat menambah pengguna. Peran di halaman itu kini tertulis Bendahara dan Pengguna, bukan Admin dan Member.
- Halaman Backup kini menjelaskan bahwa foto dan file, misalnya bukti transfer dari wali, tidak ikut di dalam file backup.
- Kalau Anda harus masuk dulu, setelah masuk Anda kembali ke halaman yang tadi dibuka, lengkap dengan pencarian dan filternya.
- Kalau internet terputus, pesannya kini berbahasa Indonesia dan meminta Anda memeriksa koneksi.
- Di HP, menu langsung tertutup setelah Anda memilih halaman, dan tombol tutup pada jendela lebih besar sehingga mudah ditekan.
- Pemberitahuan singkat, misalnya setelah menyimpan, kini muncul di kanan atas.
- Huruf tampilan kini dimuat dari aplikasi sendiri, bukan dari Google.
