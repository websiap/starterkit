Release notes of Armada, newest first. The installer catalog shows the section of each version as plain text
(`scripts/lib/release-notes.ts`): simple Indonesian, what to do before upgrading first. Text above the first version is ignored.

## 0.1.1

Unduh backup dulu sebelum memperbarui: versi ini mengubah database, jadi tidak bisa kembali ke 0.1.0.

Perbaikan penting:
- Login Google dihapus dari Pengaturan. Armada memakai nomor telepon untuk masuk, jadi login Google selalu menolak semua orang, dan pilihan Google-only membuat pegawai tidak bisa masuk. Kalau pilihan itu sempat dinyalakan, setelah diperbarui semua orang bisa masuk lagi dengan nomor telepon dan kata sandi yang lama.

Yang diperbaiki:
- Halaman Pengguna menampilkan nomor telepon di bawah nama. Hanya admin yang melihatnya.
- Pengguna bisa dicari dengan nama atau nomor telepon. Nomor boleh ditulis 08..., +62..., dengan spasi, atau dengan tanda hubung.
- Cara mencari nomor yang sama berlaku saat admin memilih Pemesan di Pesan Mobil dan mencari di Semua Pesanan.
- Nama pemesan dan nama mobil di kalender bulanan tidak lagi terpotong. Di HP, ketuk sebuah tanggal untuk melihat daftar pesanannya di bawah kalender.
- Saat admin membuka pesanan orang lain, menu yang ditandai sekarang Semua Pesanan, bukan Pesanan Saya.

Yang baru:
- Admin diminta mengisi kata sandinya sendiri saat mengganti kata sandi admin di halaman Pengguna, menambah admin, atau menjadikan seseorang admin. Ini melindungi aplikasi kalau perangkat admin dipakai orang lain. Bisa dimatikan di Pengaturan, bagian Akun & Login.
- Salah mengisi kata sandi berkali-kali saat mengganti kata sandi di Profil sekarang dibatasi.
- Di HP, menu Lainnya juga tertutup saat halaman yang sedang dibuka dipilih lagi.
- Mengubah pencarian dan filter tabel dengan cepat tidak lagi saling membatalkan.
