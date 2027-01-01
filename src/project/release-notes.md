Catatan rilis untuk katalog installer. Satu bagian per versi, terbaru di atas, teks biasa tanpa HTML atau format Markdown.

## 0.4.2
Tampilan tabel admin lebih nyaman di ponsel.
- Tabel Laporan, Karyawan, Lembur, Izin, Shift, Lokasi, dan Hari libur tampil sebagai kartu di layar kecil, dengan pilihan urutkan dan tombol aksi yang mudah dijangkau.
- Alasan izin, rentang tanggal izin, dan instruksi lembur tampil penuh tanpa terpotong di kartu ponsel.
- Tabel Pengguna juga tampil sebagai kartu di ponsel. Pesan tabel kosong dan hasil pencarian tidak ada kini tampil utuh tanpa digeser ke samping.
- Halaman Logo dan aplikasi memakai kotak unggah file baru dengan pratinjau.
- Tombol dan pilihan di layar sentuh lebih besar agar mudah ditekan.

## 0.4.1
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.4.0.
- Menambah admin, menjadikan seseorang admin, atau mengganti kata sandi admin lain sekarang meminta kata sandi Anda sendiri, juga di halaman Karyawan. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin.
- Salah memasukkan kata sandi lama saat menggantinya sekarang dibatasi.
- Jika member hanya boleh masuk lewat Google, admin tetap bisa menambah akun baru di halaman Pengguna dengan alamat email Google mereka.
- Halaman Koneksi MCP sekarang berisi cara memasang untuk setiap aplikasi AI yang diizinkan. Token untuk aplikasi AI bisa diberi nama dan masa berlaku: 7, 30, atau 90 hari, atau 1 tahun untuk token yang hanya membaca. Tombol "Buat token" muncul setelah admin mengizinkan Coding agent di Pengaturan, bagian Akses MCP.
- Pencarian dan filter di tabel tidak lagi kacau saat diubah dengan cepat.
- Huruf di aplikasi tidak lagi diambil dari Google, jadi alamat internet karyawan tidak ikut terkirim ke sana.
