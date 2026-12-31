Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.1.4
Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.3.
- Menambah admin, menjadikan akun lain admin, atau mengganti kata sandi admin di halaman Pengguna sekarang meminta kata sandi Anda sendiri. Jadi, orang yang memakai perangkat Anda tidak bisa mengambil alih akun admin.
- Salah memasukkan kata sandi lama saat menggantinya sekarang dibatasi.
- Halaman Koneksi MCP sekarang berisi cara memasang untuk setiap aplikasi AI yang diizinkan. Token untuk aplikasi AI bisa diberi nama dan masa berlaku: 7, 30, atau 90 hari, atau 1 tahun untuk token yang hanya membaca. Tombol "Buat token" muncul setelah admin mengizinkan Coding agent di Pengaturan, bagian Akses MCP.
- Claude Code dan Codex sekarang tampil dengan namanya sendiri di halaman persetujuan dan daftar koneksi.
- Pencarian dan filter di halaman Link, QR Code, dan Pengguna tidak lagi kacau saat diubah dengan cepat.

## 0.1.3
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu dari menu Backup.

Penting: orang luar tidak bisa lagi mendaftar sendiri. Dulu ada pengaturan "Pendaftaran publik", yang awalnya mati. Kalau pengaturan itu menyala, siapa pun yang mendaftar bisa melihat, mengubah, dan menghapus semua link Anda. Sekarang pengaturan itu dihapus dan pendaftaran selalu tertutup, juga kalau dulu menyala.

Yang perlu Anda lakukan: kalau "Pendaftaran publik" pernah menyala, buka menu Pengguna, yang sekarang tampil di menu samping, dan periksa daftar akun. Akun yang sudah ada tidak dihapus otomatis. Nonaktifkan akun yang tidak Anda kenal.

Kalau Anda ingin menambah orang, tekan "Tambah pengguna" di halaman itu. Ingat, setiap akun bisa melihat dan mengubah semua link.

- Kotak pencarian link tidak lagi menghapus spasi atau huruf saat Anda sedang mengetik.
- Di HP, menu samping langsung tertutup setelah Anda memilih halaman.
- Kalau Anda memakai koneksi MCP: aplikasi seperti Claude Code dan Codex sekarang juga bisa dihubungkan. Pilih "Coding agent" di Pengaturan, bagian Akses MCP.
