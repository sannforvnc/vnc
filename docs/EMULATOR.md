<!-- coderabbit-ai-generated:v1 -->

# FreeJ2ME dan kontrol

`deployment/scripts/emulator.sh` mengambil sumber FreeJ2ME dari https://github.com/hex007/freej2me pada revisi eb4ac87e9a0b212ba701691eb67ee4892b2b1173, memeriksa SHA256 dan membangun JAR dengan Ant. Lihat LICENSE upstream (GPLv3 dan ketentuan ObjectWeb ASM). Image dibuat lokal; jangan mendistribusikan biner pihak ketiga tanpa memenuhi persyaratan lisensi. KVM tidak diperlukan. Tidak ada game dari agneay/j2me-100-games disalin: izin redistribusi per judul tidak terkonfirmasi.

`game/Orbit.java` adalah MIDlet uji orisinal. Setelah image dibuat, jalankan `bash game/build.sh` lalu unggah pasangan Orbit.jar dan Orbit.jad lewat admin atau jalankan `node --env-file-if-exists=.env backend/src/orbit.js` dari root. Pilih paket dasar, lalu Koleksi Game → Orbit → Nokia 240x320 → Mulai sesi → Sambungkan. Gerakkan kotak ke bola, tekan OK, hentikan sesi dan gunakan Mulai ulang pada baris yang sama untuk memeriksa skor. Sesi baru memakai volume baru. Backup dan restore manual tersedia saat sesi berhenti. Restore menimpa berkas arsip yang cocok; berkas tambahan tetap ada.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:de9c7f6bca3fceb3d7030cd2f8f1c85758fdfef502adfcecf1ea41c849ccc346 -->

Runtime per sesi: Docker non-root, Xvfb, FreeJ2ME AWT, x11vnc dan Websockify. JAR dimasukkan melalui stdin, data persisten pada volume per UUID. Status Online berarti VNC tersedia; bukan jaminan bahwa MIDlet berjalan sempurna. Profil memilih ukuran layar, bukan simulasi perangkat sebenarnya. Auto-recovery opsional maksimal tiga kali, interval restart 10–10080 menit, pemeriksaan kira-kira 10 detik. Reconnect setelah restart karena kata sandi berganti.

## Buat sesi dari template atau file pribadi

Buka **Emulator → Buat sesi**. Pelanggan dengan paket aktif dan slot kosong dapat memilih:

- **Template siap pakai:** cari game publik dan mulai dengan profil yang ditetapkan admin. Untuk mengubah profil template, buka **Koleksi Game** di panel admin dan pilih **Profil template publik**. Judul yang sudah dipublikasikan memakai Generic MIDP 2.0 sampai admin mengganti profilnya.
- **Unggah JAR sendiri:** pilih JAR J2ME yang Anda berhak gunakan (maksimum 8 MiB), JAD opsional (maksimum 64 KiB), dan profil perangkat. File diperiksa sebelum disimpan ke koleksi pribadi. Jika emulator gagal diluncurkan setelah file tersimpan, pilih file itu kembali dari **File saya**.
- **File saya:** mulai sesi lain dengan JAR yang sudah disimpan, tanpa mengunggah lagi.

Setelah emulator siap, pilih **Main di Web** atau **RealVNC Viewer** pada daftar sesi. Template menetapkan profil layar saja; kompatibilitas bergantung pada game. Emulator terisolasi dari jaringan; game yang membutuhkan akses ke server internet tidak bisa memakai mode online dari sesi ini.


<!-- /coderabbit-ai-generated:v1 -->

Di browser, + menampilkan/menyembunyikan keypad, seret + untuk memindahkannya. Geser D-Pad untuk arah diagonal. Pengaturan membuka editor, pilih tombol dan seret, ubah label, mapping, warna, ukuran dan transparansi. Q/W untuk softkey, Enter untuk Fire, Escape membuka menu FreeJ2ME. Pengaturan disimpan per akun/game. Kontrol keyboard layar mengirim ASCII. Nilai kualitas, zoom dan posisi + berlaku di tampilan saat ini.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:79507452bbbccfc1ebd23f124c3056ec725e01d06d1a78b7866f2206d67a89c1 -->

## VNC Viewer melalui VPN WireGuard

Fitur ini opsional dan tidak aktif otomatis. Browser tetap dapat digunakan. Admin harus menyiapkan WireGuard secara terpisah pada VPS dan ponsel setiap pelanggan; installer utama **belum membuat VPN maupun profil pelanggan**. Setiap peer harus memiliki kunci sendiri dan satu IP unik `/32`. Jangan membagikan private key antarpelanggan.

Contoh rancangan: interface server `wg0` dengan `10.77.0.1/24`, port WireGuard UDP 51820, dan setiap perangkat pelanggan `10.77.0.2/32`, `10.77.0.3/32`, dan seterusnya. Pada konfigurasi server WireGuard, daftarkan hanya public key dan `AllowedIPs = 10.77.0.X/32` masing-masing peer, jangan memberi rentang milik pelanggan lain. Pelanggan mengimpor profil WireGuard yang cocok melalui jalur aman dan mengaktifkannya sebelum Viewer. `AllowedIPs` pada profil klien perlu mencakup `10.77.0.0/24` dan `Endpoint` menunjuk domain publik VPS serta port UDP WireGuard. Simpan private key secara rahasia.

Pastikan DNS `vnc.zeetasi.my.id` pada perangkat pelanggan saat VPN aktif menyelesaikan ke `10.77.0.1`. Tambahkan pada `/opt/zetavnc/.env`:

```dotenv
VNC_VPN_INTERFACE=wg0
VNC_VPN_ADDRESS=10.77.0.1
VNC_VPN_HOST=vnc.zeetasi.my.id
VNC_VPN_PORT_START=5900
VNC_VPN_PORT_END=5999
```

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:1037f0369e924bed155879199d3579eb8035ba660851b9bbf4e3582ebee171dc -->

Aktifkan interface WireGuard terlebih dahulu. Pastikan firewall hanya mengizinkan TCP 5900–5999 menuju `10.77.0.1` dari `wg0` dan memblokir akses port tersebut dari interface lain; buka UDP 51820 untuk WireGuard. Periksa aturan yang sudah ada sebelum mengubah firewall. Contoh UFW berikut mengasumsikan UFW sudah memiliki aturan SSH dan web dari installer; `insert 1` gagal bila daftar aturan kosong. Sesuaikan dengan kebijakan server dan pastikan SSH tetap dapat diakses:

<!-- /coderabbit-ai-generated:v1 -->

```bash
sudo ufw allow 51820/udp
sudo ufw insert 1 deny in to 10.77.0.1 port 5900:5999 proto tcp
sudo ufw insert 1 allow in on wg0 from 10.77.0.0/24 to 10.77.0.1 port 5900:5999 proto tcp
sudo ufw status numbered
sudo systemctl restart zetavnc
```

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:2312f9f3e97a8f8284b5227882d01bda059adbf9a2ad44a585d3d1042751fa61 -->

Superadmin mengisi IP WireGuard pelanggan di menu Pelanggan. IP harus unik dan cocok dengan peer WireGuard. Setelah perubahan konfigurasi restart sesi emulator.

Di halaman Emulator, buka sesi Online dan pilih cara bermain:

- **Main di Web** langsung membuka game dan gamepad di browser.
- **RealVNC Viewer · butuh VPN** menampilkan panduan aplikasi. Setelah mengaktifkan profil WireGuard dari admin, pilih **Tampilkan detail VNC**. Salin alamat `domain::port` ke Viewer dan gunakan password VNC sesi. Kosongkan username jika field itu muncul. Jika detail belum tersedia, gunakan browser dan minta admin memeriksa VPN.

Muat ulang detail setelah sesi restart karena port dan password dapat berubah. Menonaktifkan akun, mencabut IP, atau mengakhiri sesi memutus akses.

<!-- /coderabbit-ai-generated:v1 -->

Server mengikat listener pada alamat interface `wg0`, mencocokkan alamat peer dan akun aktif, serta membatasi percobaan koneksi. Perlindungan juga bergantung pada konfigurasi peer WireGuard dan firewall yang benar. Uji RealVNC Viewer Android dan jalur WireGuard nyata masih diperlukan sebelum pemakaian pelanggan.

<!-- /coderabbit-ai-generated:v1 -->
