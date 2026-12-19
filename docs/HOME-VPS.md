<!-- coderabbit-ai-generated:v1 -->

# Panduan portal, paket berurutan dan VPS

## Operasi

Jalankan migrasi 027 dan 028 dengan `npm run db`, lalu `npm run build` dan mulai ulang layanan. Gunakan skrip rilis saat seluruh sesi sudah selesai. Siapkan VPS_SECRET_KEY untuk enkripsi dan 2FA, PUBLIC_URL untuk nama host, ADMIN_HOST dan HTTPS sebelum mengaktifkan produksi. Jangan membuka server aplikasi langsung di Internet. Verifikasi backup dan siapkan akses pemulihan admin. Jangan jalankan backend lama setelah mengimpor VPS manual karena penjadwal lama menghapus VPS kedaluwarsa.

Cookie pelanggan hanya untuk host portal: Lax, HttpOnly, Secure di produksi. Tanpa Ingat saya: 12 jam. Dengan Ingat saya: 30 hari, diperpanjang ketika tersisa kurang dari 15 hari melalui POST /api/activity pada aktivitas, maksimum 90 hari. Polling /me tidak memperpanjang sesi. Logout mencabut token. Mengubah sandi pelanggan memutus seluruh sesi login. Admin memakai Strict 12 jam tanpa opsi ingat. Di produksi admin yang belum mendaftar 2FA hanya boleh menyelesaikan pendaftaran atau keluar. Simpan kode cadangan sebelum melanjutkan.

Beranda → Atur menyimpan susunan, visibilitas, dan aksen per akun. Ctrl/Cmd+K mencari halaman, sesi aktif, atau VPS. Gunakan menu browser untuk menambahkan portal ke layar utama. Akses tetap memerlukan jaringan.

## Paket

Pembelian pertama aktif langsung. Durasi berikutnya mulai pada akhir masa aktif, satu hari = 24 jam. Contoh: 2 slot untuk 7 hari, lalu 5 slot untuk 30 hari berarti 2 selama 7 hari, kemudian 5 selama 30 hari. Nama pembelian terbaru dapat langsung tampil bila kuota sesi dan AFK sama. Kuota tambahan invoice lama tetap mengikuti kedaluwarsa sendiri. Batas turun: pemeriksaan sesi mempertahankan sesi tertua dan menghentikan kelebihan; AFK berlebih kembali ke Normal. Batas waktu disimpan sebagai timestamptz. Daftar Paket menampilkan antrean menurut waktu perangkat.

Pembelian saldo memakai ID permintaan dan kunci dompet. Rekonsiliasi QRIS mengunci invoice sebelum memberi hak. Voucher paket admin membutuhkan sandi dan 2FA, berlaku 7 hari, hanya digest tersimpan. Tukar di Dompet. Pengembalian VPS gagal berbeda dari pembatalan paket VNC; tidak ada kebijakan otomatis untuk membatalkan waktu yang telah digunakan.

### Koreksi kuota lama

Gunakan `npm run check:activation -- ID` dan cocokkan bukti asli. Catatan saldo lama tidak selalu menyimpan snapshot spesifikasi; jangan mengira nilai katalog sekarang adalah hak historis. Migrasi tidak menebak kuota. Cadangkan database. Buat JSON privat dengan waktu ISO UTC, rentang penuh yang menyambung dan batas akhir sama dengan kedaluwarsa saat ini, misalnya:

```json
{"uid":123,"expectedExpiry":"2030-05-31T00:00:00Z","periods":[{"start":"2026-01-01T00:00:00Z","end":"2030-05-31T00:00:00Z","name":"Koreksi","slots":2,"afk_slots":1}]}
```

Jalankan sebagai pengguna aplikasi di direktori instalasi:

```sh
node --env-file=.env backend/src/repair-rental.js /path/periods.json
```

Periksa seluruh periode sebelum menambahkan `--apply DIGEST` memakai digest hasil dry-run. Skrip mengganti jadwal akun itu, tidak mengubah saldo atau tanggal akhir. Skrip menolak jika ada sesi berjalan, keadaan berubah atau jadwal putus. Simpan output awal bersama backup.

## Operator VPS

Admin → VPS & Provider → Inventaris → Sinkronkan semua region. Pilih akun aktif dan konfirmasi sandi + 2FA. Cari IPv4, isi tanggal akhir dan harga per 30 hari. Isi email untuk atribusi langsung atau kosongkan untuk kode klaim sekali pakai 15 menit. Kirim kode lewat kanal privat. Pelanggan mengisi IP dan kode di VPS Saya → Tautkan. VPS manual ditangguhkan setelah 24 jam tenggang, tidak dihapus otomatis. Saat alih pemilik, bersihkan data dan putar semua akses OS dahulu: panel hanya memindahkan hak kontrol. Penjualan web mengikuti siklus masa tenggang dan penghapusan sebelumnya.

Harga yang diterbitkan melalui panel harga memerlukan kurs, biaya, dan pemeriksaan margin termasuk untuk katalog otomatis. Pengecualian butuh alasan tercatat. Naik ukuran oleh admin setelah kesepakatan biaya; selisih diselesaikan manual. Jangan mengulang aksi yang hasilnya tidak pasti sebelum mengecek inventaris. Aksi pengguna dibatasi 100 per 24 jam. Restart biasa memakai soft reboot, restart paksa hanya sesudah kegagalan soft reboot dengan jeda dua menit antaraksi paksa. Mode pemulihan mengubah OS boot lalu meminta restart. Penanda selesai berarti permintaan API diterima, bukan bukti OS selesai booting.

Console dinonaktifkan. [Dokumentasi console](https://www.civo.com/api/console-access) menjelaskan JWT halaman web, bukan kontrak autentikasi WebSocket langsung. Jangan membagikan URI. Tidak ada rebuild aktif: [API instance](https://www.civo.com/api/instances) dan [SDK IP](https://github.com/civo/civogo/blob/master/ip.go) belum memberikan jaminan pemindahan alamat biasa dan rollback. [Snapshot](https://www.civo.com/api/instance-snapshots) berbeda dari penggantian OS. [Mode pemulihan](https://www.civo.com/api/recovery-mode) bukan reset kata sandi. Cek dukungan akun sebelum penggunaan nyata.

IP, WHOIS, rute jaringan, data image dan nama host bawaan sistem tamu bisa menunjukkan mitra. Pakai label publik netral untuk paket, region, dan OS. Jangan masukkan detail penyedia dalam berita, nama layanan, atau bantuan. Build memindai HTML, CSS, JS pelanggan, manifest, dan sumber template email. ID transaksi QRIS dan ID sesi aplikasi adalah identitas lokal atau pembayaran, bukan identitas instance.
