Release notes, newest first: `scripts/lib/release-notes.ts` reads them into the installer package. Plain Indonesian, no Markdown markup.

## 0.1.3
Sebelum memperbarui, unduh backup dari menu Backup. Setelah itu aplikasi tidak bisa kembali ke versi lama.

Yang perlu Anda lakukan setelah memperbarui:
- Buka Koneksi Kanal. Bot Telegram lama mendapat pengaman sendiri begitu ada pesan masuk. Kalau tidak tertulis "Terhubung", tekan "Hubungkan ulang".
- Kalau "Pendaftaran publik" pernah menyala, buka menu Pengguna dan nonaktifkan akun yang tidak Anda kenal. Pendaftaran kini selalu tertutup; hanya Pemilik yang bisa menambah orang.

Penting:
- Pesan yang lebih dari 90 hari kini benar-benar dihapus setiap malam, bertahap mulai malam pertama. Percakapan dengan tiket terbuka tidak dihapus.
- Analisis percakapan setiap malam awalnya mati. Hanya Pemilik yang bisa menyalakannya, di Wawasan & Perbaikan, tab Perbaikan Otomatis. Analisis memakai kunci AI Anda dan biasanya berbayar. Kopilot hanya bekerja kalau analisis itu menyala.
- Biaya analisis, saran balasan, dan uji bot kini ikut dihitung di Biaya AI dan batas bulanan. Angkanya bisa naik.

Baru:
- Telegram cukup dengan token: tempel, tekan "Hubungkan", selesai. Pesan palsu dari orang lain ditolak.
- Balasan Otomatis: jawaban tetap dan menu pilihan tanpa AI, dengan contoh dan pratinjau.
- Stiker, foto, video, dan dokumen kini tercatat di Kotak Masuk, dan pelanggan diminta menulis teks. Foto dari Telegram bisa dibuka.

Yang berubah:
- "hubungi admin", "minta CS", dan kalimat serupa kini memanggil tim Anda. Daftar kata yang pernah Anda ubah tidak kami sentuh.
- Tanpa AI, pesan yang tidak terjawab mendapat pesan maaf dan tim Anda mendapat tiket.
- WhatsApp dan GOWA tertulis "Tersimpan, belum diperiksa", karena aplikasi tidak memeriksanya. Coba kirim pesan sendiri.
- Kampanye tidak lagi menyebut balasan WhatsApp gratis. Meta bisa menagih setiap pesan.
- Saat batas biaya AI tercapai, analisis dan tindak lanjut otomatis berhenti. Untuk jawaban ke pelanggan, Anda memilih model hemat atau menghentikan AI.
- Kotak Masuk menunjukkan balasan yang gagal terkirim.
