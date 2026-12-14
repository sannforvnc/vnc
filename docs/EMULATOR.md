<!-- coderabbit-ai-generated:v1 -->

# FreeJ2ME dan kontrol

`deployment/scripts/emulator.sh` mengambil sumber FreeJ2ME dari https://github.com/hex007/freej2me pada revisi eb4ac87e9a0b212ba701691eb67ee4892b2b1173, memeriksa SHA256 dan membangun JAR dengan Ant. Lihat LICENSE upstream (GPLv3 dan ketentuan ObjectWeb ASM). Image dibuat lokal; jangan mendistribusikan biner pihak ketiga tanpa memenuhi persyaratan lisensi. KVM tidak diperlukan. Tidak ada game dari agneay/j2me-100-games disalin: izin redistribusi per judul tidak terkonfirmasi.

`game/Orbit.java` adalah MIDlet uji orisinal. Setelah image dibuat, jalankan `bash game/build.sh` lalu unggah pasangan Orbit.jar dan Orbit.jad lewat admin atau jalankan `node --env-file-if-exists=.env backend/src/orbit.js` dari root. Pilih paket dasar, lalu Koleksi Game → Orbit → Nokia 240x320 → Mulai sesi → Sambungkan. Gerakkan kotak ke bola, tekan OK, hentikan sesi dan gunakan Mulai ulang pada baris yang sama untuk memeriksa skor. Sesi baru memakai volume baru. Backup dan restore manual tersedia saat sesi berhenti. Restore menimpa berkas arsip yang cocok; berkas tambahan tetap ada.

Runtime per sesi: Docker non-root, Xvfb, FreeJ2ME AWT, x11vnc dan Websockify. JAR dimasukkan melalui stdin, data persisten pada volume per UUID. Status Online berarti VNC tersedia; bukan jaminan bahwa MIDlet berjalan sempurna. Profil memilih ukuran layar, bukan simulasi perangkat sebenarnya. Auto-recovery opsional maksimal tiga kali, interval restart 10–10080 menit, pemeriksaan kira-kira 10 detik. Reconnect setelah restart karena kata sandi berganti.

Di browser, + menampilkan/menyembunyikan keypad, seret + untuk memindahkannya. Geser D-Pad untuk arah diagonal. Pengaturan membuka editor, pilih tombol dan seret, ubah label, mapping, warna, ukuran dan transparansi. Q/W untuk softkey, Enter untuk Fire, Escape membuka menu FreeJ2ME. Pengaturan disimpan per akun/game. Kontrol keyboard layar mengirim ASCII. Nilai kualitas, zoom dan posisi + berlaku di tampilan saat ini.

Untuk klien eksternal, operator harus menyediakan jalur privat yang membatasi forwarding hanya ke port milik pelanggan. Port loopback dinamis dan kata sandi terlihat di Pengaturan → VNC eksternal. Hubungkan viewer ke ujung lokal tunnel privat, bukan port publik VPS. Jangan memberikan shell VPS umum kepada pelanggan. Penyediaan VPN/tunnel per pelanggan belum otomatis.
