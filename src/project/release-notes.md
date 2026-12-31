Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.3.2
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.3.1.
- Menambah admin, menjadikan akun lain admin, atau mengganti kata sandi admin lain di halaman Pengguna sekarang meminta kata sandi Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin.
- Salah memasukkan kata sandi lama saat menggantinya sekarang dibatasi.
- Halaman Koneksi MCP sekarang berisi cara memasang untuk setiap aplikasi AI yang diizinkan. Token untuk aplikasi AI bisa diberi nama dan masa berlaku: 7, 30, atau 90 hari, atau 1 tahun untuk token yang hanya membaca. Tombol "Buat token" muncul setelah admin mengizinkan Coding agent di Pengaturan, bagian Akses MCP.
- Claude Code dan Codex sekarang tampil dengan namanya sendiri saat meminta izin dan di daftar Koneksi MCP.
- Pencarian dan filter di tabel Pengguna tidak lagi kacau saat diubah dengan cepat.

## 0.3.1
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu dari menu Backup. Isinya antara lain akun, bookmark, catatan, dan daftar, tetapi bukan gambar dan PDF.

Penting: orang luar tidak bisa lagi mendaftar sendiri. Dulu ada pengaturan "Pendaftaran publik", yang awalnya mati. Kalau pengaturan itu menyala, siapa pun bisa mendaftar dengan alamat email orang lain, lalu menerima undangan daftar yang sebenarnya untuk pemilik email itu. Sekarang pengaturan itu dihapus dan pendaftaran selalu tertutup, juga kalau dulu menyala. Hanya admin yang bisa menambah orang.

Yang perlu Anda lakukan: kalau "Pendaftaran publik" pernah menyala, buka menu Pengguna dan periksa daftar akun. Akun yang sudah ada tidak dihapus otomatis. Nonaktifkan akun yang tidak Anda kenal. Akun itu lalu tidak bisa masuk lagi, juga dari aplikasi ponsel.

Cara menambah orang: buka menu Pengguna, lalu tekan "Tambah pengguna" dan buat kata sandi sementara. Orang itu masuk dulu lewat web untuk mengganti kata sandinya, baru memakai aplikasi ponsel Karakeep. Kalau Anda memakai mode login "Google-only untuk pengguna", cukup isi email Google orangnya.

- Tombol daftar di aplikasi Karakeep membuka halaman masuk Keepit. Di sana kini tertulis bahwa akun baru diminta ke admin.
- Di HP, menu samping langsung tertutup setelah Anda memilih halaman.
