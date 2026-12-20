<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e15ac3078bfe22228236a601d4fbef2e0d03137f5868a9937676c058643b927a -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:33ccac89b6c5643f72e938a1c07a0dea65d976c665c7c3d71634e3bc3aca9e29 -->

# FreeJ2ME dan kontrol

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:672ec38dba95741fd6a07292baca06dc7d13b8d7a447fc0760717517f6285723 -->

## Input, Viewer publik dan AFK

### Player di HP

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:c7ba01afa9f8c67f9bd79f9288848cf8ad96e5cc7ee104cf2a0ff32ea6992211 -->

Seret tombol + dari titik yang disentuh. Dalam editor, tahan 250 ms atau geser lebih dari 8 piksel. Kunci tata letak untuk mencegah perpindahan. Posisi dibedakan menurut akun, game dan orientasi di perangkat ini. Kode berbagi hanya untuk tata letak. Geser dari tepi untuk membuka Sesi; berpindah memutus Viewer web lama, sementara emulator tetap berjalan. Cubit untuk zoom, geser dua jari untuk menggeser tampilan, ketuk dua kali di ruang kosong di luar gambar untuk Fit/1:1 dan ketuk tiga jari untuk overlay. Pratinjau keyboard lokal bukan konfirmasi penerimaan oleh game. Sembunyikan teks saat mengetik sandi. Rekaman maksimal 30 detik bisa memuat informasi di layar; unduh hanya jika aman. Ping mengukur portal dan FPS memperkirakan pembaruan tampilan VNC.

Dalam mode Sentuh langsung, tiap ketukan di gambar dikirim saat jari menyentuh layar. Ketukan berulang tetap masuk ke game. Untuk mengubah skala tanpa ruang kosong, pilih **Lainnya → 1:1 / Fit**. Jika opsi **Tahan: klik kanan** diaktifkan, ketukan biasa menunggu jari diangkat dan menahan 550 ms mengirim klik kanan. Kembali ke **Tahan: normal** untuk respons tercepat. Pilih **Lainnya → Putus koneksi** untuk meninggalkan sesi AFK berjalan. **Stop** menghentikan seluruh sesi setelah konfirmasi.

<!-- /coderabbit-ai-generated:v1 -->

### Peringatan dan pemulihan AFK

Ghost Alert mengenali kata seperti hantu, ghost, kode atau delapan angka pada teks yang digambar. Agen mengunci tombol otomatis dan pemulihan. Buka layar, tangani dialog sendiri, lalu pilih Lanjutkan setelah teks baru tampil dan kolom kehilangan fokus. Jika layar statis, buka kembali layar permainan agar digambar ulang. Peringatan meningkat setelah 3 menit secara default. Kata umum bisa memicu alarm keliru; font gambar bisa tidak terbaca. Tidak ada pembacaan atau pengiriman kode otomatis.

Notifikasi Telegram opsional: di .env server isi TELEGRAM_BOT_TOKEN dan TELEGRAM_USER_123 untuk pelanggan ID 123 atau TELEGRAM_ADMIN_1 untuk sesi pribadi admin ID 1, dengan ID chat privat yang sudah diverifikasi. Mulai percakapan dengan bot lebih dulu dan restart layanan setelah konfigurasi. Hanya pesan status dikirim. Periksa banner panel jika pengiriman gagal.

Atur ambang HP/MP, tombol angka, cooldown, batas per jam dan batas percobaan di AFK. Gunakan teks berlabel seperti HP 12/100 atau kalibrasi posisi, lebar dan warna RGB bar horizontal pada resolusi game. Tanpa pembacaan yang cocok, agen tidak menekan item. Item habis, percobaan gagal atau batas penggunaan menghentikan hunt. Dalam mode Normal rekam rute melalui gamepad atau keypad dari titik acuan, lalu pilih rute di AFK. Maksimal lima rute per sesi, masing-masing 100 ketukan dengan jeda 60–30000 ms; durasi menahan tombol tidak direkam. Nama zona harus cocok dengan teks yang digambar game. Setelah revive atau relog, agen mencoba rute dan berhenti jika tujuan tidak terbaca setelah batas percobaan. Uji dengan game dan resolusi yang dipakai sebelum ditinggal.


<!-- /coderabbit-ai-generated:v1 -->

Viewer `public` lewat gateway utama adalah alternatif opsional untuk langkah VPN. Lihat [panduan klien](CLIENT-SETUP.md) dan [risiko jaringan](SECURITY.md). Izin Viewer terpisah dari `GAME_NETWORK=restricted` serta izin keluar per game. Akses Viewer tidak mengaktifkan internet MIDlet.

`deployment/freej2me/input.patch` diterapkan setelah verifikasi sumber yang dipin. Ekstensi GPLv3 atau lebih baru ada di `deployment/freej2me/lcdui/`; pertahankan lisensi dan sediakan sumber yang sesuai bila mendistribusikan hasil modifikasi. Repo hanya memuat patch dan sumber ekstensi, bukan biner emulator. Input standar TextBox/Form ditangani langsung karena FreeJ2ME menggambar komponen sendiri. UI Canvas kustom dapat memerlukan pemetaan game. Agen mengirim fokus lewat status yang dipoll sekitar satu detik. Hanya kategori teks dari drawString/drawChars disimpan di ring sementara. Untuk font bitmap gunakan penanda khusus sesi: koordinat kiri atas 3×3 dan RGB; minimal lima piksel cocok. Hindari warna latar umum.

Normal tidak mengirim tombol. Kill memutar urutan 5 (OK) dan 1–3 (skill), jeda acak 300–900 ms. Revive menekan OK saat dialog terdeteksi dengan batas per jam. Relog mencoba OK, turun sebanyak slot−1 dan OK; arti slot 1–3 adalah asumsi. Hanya gunakan bila game dapat masuk dengan RMS sendiri. Percobaan menunggu 10 detik hingga 5 menit. Hitungan adalah tindakan yang dicoba, bukan bukti karakter berhasil masuk. Deteksi heuristik dapat salah. Otomatisasi dapat melanggar aturan server dan akun menjadi tanggung jawab pengguna.

Pilih Fitur sebelum mulai atau ubah di Player → AFK. Paket utama menentukan kuota AFK. Jadwal Naga/Garuda/Global adalah contoh, bukan jadwal resmi. Admin dapat mengubahnya di Administrasi. Pilihan disalin ke sesi; jendela dapat melintasi tengah malam. Saat jeda, input otomatis dan restart terjadwal ditunda. Jika layar diam melewati batas dan agen masih merespons, pengawas memulai ulang JVM dalam kontainer yang sama tanpa menutup Viewer. Jika agen tidak merespons setelah tiga pemeriksaan dan tidak mengonfirmasi restart, pengawas memulihkan sesi dengan volume RMS yang sama. Buka kembali detail Viewer setelah pemulihan sesi. Batasnya tiga pemulihan AFK per jam. Status Perlu perhatian menghentikan input hingga pengaturan diterapkan kembali. Tidak ada Up Item.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e6ec3a199354edd40f307fadddfa74fe1337c46ac3b5b9df6bec6c57899ccad2 -->

`deployment/scripts/emulator.sh` mengambil sumber FreeJ2ME dari https://github.com/hex007/freej2me pada revisi eb4ac87e9a0b212ba701691eb67ee4892b2b1173, memeriksa SHA256 dan membangun JAR dengan Ant. Lihat LICENSE upstream (GPLv3 dan ketentuan ObjectWeb ASM). Image dibuat lokal; jangan mendistribusikan biner pihak ketiga tanpa memenuhi persyaratan lisensi. KVM tidak diperlukan.

## Katalog starter

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:43dd3d3eeadbde079dfd3a1595b93cbcb96657317e3278b0205c20c6c07964b3 -->

Installer dan update ZetaVNC mengimpor 30 judul JAR/JAD resmi dari [J2ME Game Archive](https://github.com/agneay/j2me-100-games), dengan [lisensi MIT](../game/starter/LICENSE). Pengguna dengan slot tersedia bisa langsung masuk ke **Emulator → Buat sesi → Template siap pakai**. Semua game mulai dengan **Generic MIDP 2.0 (240×320)**. Gunakan D-Pad, OK, softkey, atau angka sesuai petunjuk game. Template starter tetap memakai jaringan `none`.

<!-- /coderabbit-ai-generated:v1 -->

Aset rilis dipaketkan bersama repositori dan diverifikasi dengan SHA256 sebelum diimpor; server tidak mengunduh game satu per satu. Importer melewati judul publik dengan nama sama atau checksum JAR yang sudah ada. Nama, versi, profil, deskripsi dan status aktif yang diubah admin dipertahankan pada update berikutnya. Game pribadi tidak diubah. Untuk instalasi lokal, jalankan `npm run db` lalu `npm run seed:starter`.


<!-- /coderabbit-ai-generated:v1 -->

`game/Orbit.java` adalah MIDlet uji orisinal. Setelah image dibuat, jalankan `bash game/build.sh` lalu unggah pasangan Orbit.jar dan Orbit.jad lewat admin atau jalankan `node --env-file-if-exists=.env backend/src/orbit.js` dari root. Pilih paket dasar, lalu Koleksi Game → Orbit → Nokia 240x320 → Mulai sesi → Sambungkan. Gerakkan kotak ke bola, tekan OK, hentikan sesi dan gunakan Mulai ulang pada baris yang sama untuk memeriksa skor. Sesi baru memakai volume baru. Backup dan restore manual tersedia saat sesi berhenti. Restore menimpa berkas arsip yang cocok; berkas tambahan tetap ada.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:de9c7f6bca3fceb3d7030cd2f8f1c85758fdfef502adfcecf1ea41c849ccc346 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:75b8a049b2b5618de0804118479038a100a42f43454c5295024669fd6b19914a -->

Runtime per sesi: Docker non-root, FreeJ2ME AWT dan Xtigervnc 16 bit dengan VncAuth, AlwaysShared dan --init. JAR dimasukkan melalui stdin, data persisten pada volume per UUID. Status Online berarti VNC tersedia; bukan jaminan bahwa MIDlet berjalan sempurna. Profil memilih ukuran layar, bukan simulasi perangkat sebenarnya. Auto-recovery opsional maksimal tiga kali, interval restart 10–10080 menit, pemeriksaan kira-kira 10 detik. Reconnect setelah restart karena kata sandi berganti.

**Mode Ringan** (/play/UUID) untuk sesi yang sudah Online. Start menyimpan pengaturan AFK dan menyambungkan layar, Reset mengembalikan isian. Setelah tab tersembunyi dua menit, viewer dilepas dan tersambung kembali saat aktif. Menutup viewer tidak menghentikan emulator. Hanya Stop menghentikan sesi secara eksplisit. Ping yang ditampilkan mengukur portal; FPS menghitung pembaruan noVNC. Lihat [benchmark](BENCHMARK.md) untuk metode pengukuran.

<!-- /coderabbit-ai-generated:v1 -->

## Buat sesi dari template atau file pribadi

Buka **Emulator → Buat sesi**. Pelanggan dengan paket aktif dan slot kosong dapat memilih:

- **Template siap pakai:** cari game publik dan mulai dengan profil yang ditetapkan admin. Untuk mengubah profil template, buka **Koleksi Game** di panel admin dan pilih **Profil template publik**. Judul yang sudah dipublikasikan memakai Generic MIDP 2.0 sampai admin mengganti profilnya.
<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:82583ed59ad4dcfc0559e560ba40b7289b88e66b1a9fecdd638e686e5de6d064 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:300cb86c55091f834d96db557ddd21eb093e2617484d034503f654323939ca50 -->

- **Unggah JAR sendiri:** unggah JAR MIDlet J2ME asli, atau ZIP maksimal 8 MiB yang berisi tepat satu JAR dan paling banyak satu JAD pasangannya (64 KiB). ZIP yang sebenarnya JAR (manifest MIDlet dan kelas utama di dalam arsip) diproses sebagai JAR dengan pemeriksaan yang sama. Paket Android/J2ME Loader seperti `converted.dex` bersama `pp.jar` ditolak; gunakan JAR MIDlet asli. File valid disimpan di koleksi pribadi. Jika FreeJ2ME gagal menjalankan game, coba JAR asli atau profil lain, atau buat sesi baru setelah mengganti versi.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->- **File saya:** mulai sesi lain dengan JAR yang sudah disimpan, tanpa mengunggah lagi.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:a1d3ee2243fb9fed7f7b8918f3f45f05373a3996bcbaa7bc4163eb299cfff88c -->

Setelah emulator siap, pilih **Main di Web** atau **RealVNC Viewer** pada daftar sesi.

## Jaringan untuk game online

`GAME_NETWORK=none` adalah bawaan. Instalasi dan pembaruan memasang `zeta-egress.service` dan soket pemeriksa. Untuk mengaktifkan jaringan terbatas:

1. Pastikan Docker memakai iptables dengan `DOCKER-USER`, subnet `172.30.240.0/24` kosong, dan layanan `zeta-egress` aktif. Pada worker lama yang baru pertama kali menerima kode ini melalui updater versi lama, jalankan `cd /opt/zetavnc-worker && sudo bash deployment/scripts/setup-egress.sh` sekali setelah pembaruan.
2. Periksa `sudo /usr/local/libexec/zeta-egress --check` pada setiap VPS (harus `OK`). Jika gagal, lihat `sudo journalctl -u zeta-egress` dan perbaiki konflik sebelum `sudo systemctl restart zeta-egress`. Pratinjau tanpa menulis aturan: `bash deployment/scripts/game-egress.sh --dry-run`.
3. Setel `GAME_NETWORK=restricted` di `/opt/zetavnc/.env` dan di `/etc/zetavnc-worker.env` untuk setiap region yang diizinkan. Mulai ulang `zetavnc` di utama dan `zetavnc-worker` di region setelah sesi berhenti. Worker lama tanpa dukungan ini tetap offline untuk game.
4. Di panel admin, edit game publik dan centang **Izinkan jaringan terbatas**. Migrasi 011 menandai template publik bernama persis **Ksatria Online** (tanpa membedakan kapital) yang sudah ada. Izin mengikuti game lintas versi, berlaku saat mulai sesi berikutnya. Untuk mencabut segera, hentikan sesi terkait.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:aa37aeaf4223d2a890160013a1d8fc3b47f29c074d2e9389220c147fa8900b45 -->

**Patch koneksi FreeJ2ME.** Setelah memverifikasi sumber, installer menerapkan `deployment/freej2me/` dan menambahkan deklarasi `IOException` pada antarmuka sebelum kompilasi. Image utama dibangun ulang saat update. Worker membangun ulang jika sumber patch, Dockerfile, peluncur, atau skrip build berubah. Hentikan sesi lama dan mulai lagi untuk memakai image baru. Jika nama game **KsatriaOnline** tanpa spasi, periksa izin secara manual di **Koleksi Game**: migrasi 011 tidak mengaktifkannya. Pembaruan tidak mengubah izin yang telah dipilih admin.

`Connector.open` mendukung klien `socket://host:port` dan `http://` (GET, HEAD, POST), stream data dan opsi socket. Akses Siemens `resource:` tetap tersedia. Batas waktu koneksi 10 detik; baca HTTP 30 detik, baca TCP 30 detik bila MIDlet meminta timeout. HTTP mengembalikan status pengalihan ke MIDlet tanpa mengikuti URL baru. Belum ada HTTPS, UDP atau socket server. Diagnosis tidak menampilkan alamat atau data yang dikirim MIDlet. Koneksi transport belum membuktikan kompatibilitas protokol atau keberhasilan login.

Uji dari root repo pada Linux menggunakan akun non-root dengan sudo, JDK 17, Ant, Python 3, iproute2, Xvfb dan xauth: `bash deployment/scripts/emulator.sh --jar-only` lalu `bash tests/connector-test.sh`. Tes menjalankan MIDlet dan server HTTP/TCP lokal dalam namespace jaringan terpisah dengan alamat dokumentasi `192.0.2.1`.

<!-- /coderabbit-ai-generated:v1 -->

**Diagnosis jaringan** menampilkan indikasi kegagalan yang pernah tercatat selama sesi aktif, termasuk setelah menu terbuka. Ketiadaan pesan tidak membuktikan koneksi berhasil: game dapat menangkap pengecualian tanpa mencetaknya.

<!-- /coderabbit-ai-generated:v1 -->


<!-- /coderabbit-ai-generated:v1 -->

Di browser, + menampilkan/menyembunyikan keypad, seret + untuk memindahkannya. Geser D-Pad untuk arah diagonal. Pengaturan membuka editor, pilih tombol dan seret, ubah label, mapping, warna, ukuran dan transparansi. Q/W untuk softkey, Enter untuk Fire, Escape membuka menu FreeJ2ME. Pengaturan disimpan per akun/game. Kontrol keyboard layar mengirim ASCII. Nilai kualitas, zoom dan posisi + berlaku di tampilan saat ini.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:79507452bbbccfc1ebd23f124c3056ec725e01d06d1a78b7866f2206d67a89c1 -->

## VNC Viewer melalui VPN WireGuard

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:ba3a74477b59907535314f0bd345d0d41983586b40009057259893933879dee3 -->

### Setup otomatis untuk instalasi standar

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:6f41cf17e79cb311992c451274aee627a1b41e9102161e39513c09c236964a6d -->

Jalankan installer dengan opsi `--update-vpn` dari terminal SSH VPS Ubuntu 22.04. Installer tetap membuat backup, memperbarui aplikasi dan mempertahankan konfigurasi VPN lama. Setup baru membuat interface `wg-zeta`, membuka UDP 51821 di UFW dan mengikat VNC pada alamat privat `10.77.240.1`. Port TCP VNC tetap khusus jaringan WireGuard. Jika ada firewall tambahan pada panel VPS, izinkan UDP 51821 di sana juga. Endpoint memakai nilai tersimpan atau VNC_PUBLIC_HOST; gunakan alamat DNS langsung ke VPS (jangan melalui proxy HTTP). Jika berbeda, atur `ZETA_VPN_ENDPOINT` pada proses sudo.

<!-- /coderabbit-ai-generated:v1 -->

Masukkan ID pelanggan yang terlihat di panel admin ketika diminta, atau tekan Enter untuk menyiapkan server saja. Untuk menambah pelanggan lagi, jalankan `sudo env ZETA_VPN_USER_ID=42 bash /opt/zetavnc/deployment/scripts/vpn.sh` dengan ID yang sesuai. Skrip mengaitkan alamat VPN dengan akun. Ambil file `/etc/wireguard/zetavnc-clients/pelanggan-42.conf` melalui SFTP yang terautentikasi, lalu kirim secara privat ke pemilik akun untuk diimpor ke WireGuard. File ini berisi kunci privat; simpan dengan izin 0600 jika disalin, hapus salinan transit, dan jangan bagikan antar pelanggan.

Di ponsel, aktifkan profil WireGuard, mulai ulang sesi emulator bila sudah berjalan, buka **RealVNC Viewer → Tampilkan detail VNC**, lalu gunakan alamat privat dan password sesi yang ditampilkan.

### Setup manual untuk server dengan VPN yang sudah ada

Browser tetap dapat digunakan tanpa VPN. Jika sudah memakai konfigurasi lain, pertahankan setup yang ada. Setiap peer harus memiliki kunci sendiri dan satu IP unik `/32`.

<!-- /coderabbit-ai-generated:v1 -->

Contoh rancangan: interface server `wg0` dengan `10.77.0.1/24`, port WireGuard UDP 51820, dan setiap perangkat pelanggan `10.77.0.2/32`, `10.77.0.3/32`, dan seterusnya. Pada konfigurasi server WireGuard, daftarkan hanya public key dan `AllowedIPs = 10.77.0.X/32` masing-masing peer, jangan memberi rentang milik pelanggan lain. Pelanggan mengimpor profil WireGuard yang cocok melalui jalur aman dan mengaktifkannya sebelum Viewer. `AllowedIPs` pada profil klien perlu mencakup `10.77.0.0/24` dan `Endpoint` menunjuk domain publik VPS serta port UDP WireGuard. Simpan private key secara rahasia.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:62cf574b8d558973b8e4f76034aa9292d17ba49a10a68e2f39a186c95e6f1980 -->

Pastikan DNS `vnc.zeetasi.cloud` pada perangkat pelanggan saat VPN aktif menyelesaikan ke `10.77.0.1`. Tambahkan pada `/opt/zetavnc/.env`:

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:ce045a8cf52bac0e60587b97ca2478b937acc70e6da21b9000c7d718f5ccb3e0 -->

```dotenv
VNC_VPN_INTERFACE=wg0
VNC_VPN_ADDRESS=10.77.0.1
VNC_VPN_HOST=vnc.zeetasi.cloud
VNC_VPN_PORT_START=5900
VNC_VPN_PORT_END=5999
```

<!-- /coderabbit-ai-generated:v1 -->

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
