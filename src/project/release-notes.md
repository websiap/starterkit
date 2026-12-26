Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.1.3
Versi ini menjelaskan apa yang tidak ikut di file backup, dan memperbaiki tampilan email yang lampirannya sudah tidak ada.

- Halaman Backup kini menjelaskan bahwa lampiran, email asli (file .eml), dan tampilan email dengan gambar dan warna tidak ikut di file backup. Yang ikut adalah teks emailnya. Di sana juga ada cara menyimpan lampiran penting.
- Setelah data dipulihkan, sebuah email bisa kehilangan lampiran dan tampilan aslinya. Dulu email seperti itu menampilkan pesan kesalahan. Sekarang teksnya tetap bisa dibaca, dan aplikasi memberi tahu apa yang sudah tidak ada.
- Halaman depan dulu menyebut "Kotak email pribadi". Itu keliru: semua orang yang punya akun membaca email yang sama. Tulisannya sekarang "Kotak email bersama".

Yang perlu Anda lakukan: kalau ada lampiran penting, buka emailnya dan unduh lampirannya ke komputer Anda. File backup tidak menyimpannya.

Email, alamat, dan pengaturan Anda tidak berubah. Anda bisa kembali ke versi 0.1.2 kapan saja.

## 0.1.2
Setelah memperbarui, aplikasi tidak bisa kembali ke versi sebelumnya. Unduh backup dulu dari menu Backup. Isinya antara lain akun, alamat, label, dan teks email, tetapi bukan lampirannya.

Penting: orang luar tidak bisa lagi mendaftar sendiri. Dulu ada pengaturan "Pendaftaran publik", yang awalnya mati. Kalau pengaturan itu menyala, siapa pun yang mendaftar bisa membaca dan menghapus semua email di kotak masuk bersama. Sekarang pengaturan itu dihapus dan pendaftaran selalu tertutup, juga kalau dulu menyala. Hanya admin yang bisa menambah orang.

Yang perlu Anda lakukan: kalau "Pendaftaran publik" pernah menyala, buka menu Pengguna dan periksa daftar akun. Akun yang sudah ada tidak dihapus otomatis. Nonaktifkan akun yang tidak Anda kenal.

Cara menambah orang: buka menu Pengguna, lalu tekan "Tambah pengguna" dan buat kata sandi sementara. Kalau Anda memakai mode login "Google-only untuk pengguna", cukup isi email Google orangnya.

- Admin bisa mengisi nama untuk tiap akun, supaya daftar Pengguna lebih mudah dibaca.
- Di HP, menu samping langsung tertutup setelah Anda memilih halaman.
