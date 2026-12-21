<!-- coderabbit-ai-generated:v1 -->

# Porting backend Rust

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:91b7cd5784ef52b761b8141f0c9e704a6fadcd2e111ec4490a5c3983c89567f4 -->

Portal Rust mandiri memakai Axum, Maud dan PostgreSQL. HTML dirender di server agar tidak perlu Node/npm atau bundler. Status selesai berlaku untuk cakupan yang dijelaskan, bukan izin mengganti backend aktif.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:be87d5ad76d1660c4f523ed3e99105d803e103efe95367d1f51ee92dc0248b4b -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:426809ee2127bcfff4dc699f89ade818d36c211e882818a7298c06b9a353d63b -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:fa622d816ef271063cb6eb9dd217bde3371bf17b18fe32a9a437304d649ba889 -->

| Alur | Status | Implementasi dan batas verifikasi |
|---|---|---|
| HTTP dan migrasi, admin awal | selesai | main.rs; restore PostgreSQL dan migrasi berulang |
| Login, peran, sesi, pencabutan, pengaturan | selesai | portal/auth.rs, account.rs; pelanggan dan superadmin. Tanpa faktor kedua sesuai keputusan pemilik. |
| Worker region | BELUM DIUJI | slots.rs, portal/engine.rs; Docker context per UUID, kuota dan drain. Uji lokal memakai Docker tiruan. |
| Emulator, Viewer browser dan jaringan | BELUM DIUJI | WebSocket RFB, volume persisten, bridge zeta-game, socket verifikasi egress. Uji VPS memerlukan Docker, cgroup dan internet. |
| Sewa VPS manual, kuota, saldo, aktivasi dan refund | selesai | portal/vps.rs; verifikasi, instalasi kunci SSH dan penghapusan VM dilakukan operator. Tidak mencakup otomatisasi API provider Node. |
| Stok akun cloud dan penyerahan | selesai | portal/cloud.rs; stok terenkripsi, transaksi saldo, verifikasi sandi. |
| Paket, voucher, saldo | selesai | portal/pages.rs, plans.rs, settlement.rs; pembelian lewat saldo setelah deposit. |
| Fintar: invoice, pemulihan, webhook, poller dan status | selesai | checkout.rs, fintar_*.rs, portal/payment.rs; uji mock QRIS dan VA, verifikasi manual dan status HTMX. |
| Fintar eksternal | BELUM DIUJI | VPS memeriksa Sandbox, Nginx dan webhook publik; tidak membuat pembayaran live. |
| Admin dan portal pelanggan | selesai | portal/admin.rs, members.rs, catalog.rs, pages.rs, player.rs; monitor pembayaran, webhook, sesi dan kesehatan. |
| Email, katalog, cadangan | selesai | sendmail tiruan, unggah JAR admin, scripts/recovery.sh. Pengiriman email eksternal BELUM DIUJI. |
| Instalasi dan pembaruan VPS | BELUM DIUJI | scripts/install.sh, update.sh, vps-selftest.sh. Uji rollback memakai tiruan systemd dan Nginx. |

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e40a1719ee4873579143201c3d85a190aef7ae76e6ec924b9f6cb41f15acfb56 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f923b4d79c4512a8136aa99a49408a4ef3b5778329bda4e14f5c28e0f68d8187 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f5a897da4a1bbea3f4782e1984d01dbe337018bc6aae7f751d759f9964e6bdd7 -->

Jalankan scripts/verify.sh sandbox dari akar repo dengan dependensi Cargo sudah di-cache dan Chromium Preview terhubung. Gunakan scripts/vps-selftest.sh pada instalasi uji terpisah. Skrip instalasi menolak /opt/zetavnc. Perintah site hanya untuk database baru zeta_rust_site dan FINTAR_SANDBOX=0; perintah portal tetap khusus database uji. Jangan mencampur saldo simulasi dengan pembayaran asli.

Untuk region, siapkan image zetavnc dan firewall di masing-masing worker. Buat konteks Docker SSH bernama zeta-UUID untuk pengguna layanan, sesuaikan UUID dengan emulator_regions.id, isi ZETA_WORKERS dengan UUID dipisah koma. Untuk game online teruskan /run/zeta-egress.sock worker ke /run/zeta-egress-UUID.sock lokal melalui SSH terautentikasi dengan kepemilikan root dan grup docker. Jangan gunakan endpoint Docker TCP terbuka. Tanpa bukti firewall, game online ditolak.

Skrip rust-only.sql hanya untuk database Rust terpisah: tabel lama yang kosong dibersihkan; riwayat transaksi, data lama dan migrasi bersama tetap ada. Artefak tidak memuat aplikasi Node. Berkas fixtures/probe.jar hanya dipakai uji, tidak diterbitkan ke katalog.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

Publikasi dan cutover Rust menunggu paritas login, izin, transaksi, job provider, file, WebSocket, Viewer dan worker, serta uji rollback pada database dan jaringan uji. Jangan mengarahkan trafik produksi ke mode check.

<!-- /coderabbit-ai-generated:v1 -->
