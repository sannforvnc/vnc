<!-- coderabbit-ai-generated:v1 -->

# Instalasi baru pada VPS kosong

Jika database lama hilang, instalasi ini membuat database dan kunci enkripsi baru. Akun, saldo, paket, riwayat, game dan simpanan dalam database lama tidak dipulihkan. Jangan gunakan prosedur ini jika masih akan memulihkan backup; lihat [RECOVERY](RECOVERY.md). Simpan juga volume Docker pada worker lama yang mungkin berisi progres AFK.

Gunakan Ubuntu 22.04 kosong. Pastikan akses konsol provider dan SSH berfungsi. Atur A untuk zetavnc.zeetasi.cloud, admin.zeetasi.cloud dan vnc.zeetasi.cloud ke IP publik baru sebagai DNS-only. Hapus AAAA yang tidak dipakai. Pastikan port 80/443 dan port SSH dapat dijangkau melalui firewall provider.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:cfd946010a34c37bf2a57e75d3b88b168de9c794243176ce7c6fa1342b8299a9 -->

Jalankan skrip install-fresh-server.sh dari commit rilis melalui terminal interaktif, dengan commit lengkap dan IP publik sebagai argumen. Teruskan port koneksi ke sudo dengan `sudo env SSH_CONNECTION="${SSH_CONNECTION:-}" bash -s -- …`. Skrip membaca port server dari sesi SSH agar aturan UFW sesuai. Jika informasi sesi tidak tersedia, skrip meminta port dan memeriksa listener OpenSSH atau ssh.socket. Skrip juga memeriksa DNS dan NTP, kemudian mengambil commit yang ditentukan dan menjalankan installer standar. Installer meminta key Fintar opsional, kata sandi admin minimal 12 karakter dan key SMTP2GO. Masukkan rahasia hanya pada prompt tersembunyi. SMTP2GO perlu key yang dapat mengirim email dan domain pengirim yang terverifikasi; tanpa SMTP2GO pendaftaran pelanggan belum dapat diverifikasi.

<!-- /coderabbit-ai-generated:v1 -->

Installer mengaktifkan akses Viewer publik DNS-only pada vnc.zeetasi.cloud, port TCP 25000–25099; sambungan RealVNC publik tidak terenkripsi. Periksa juga firewall provider. Batasi IP pengguna seperti dijelaskan di [EMULATOR](EMULATOR.md). Pasang TLS untuk kedua portal, periksa login, buat pelanggan uji dan jalankan sesi Orbit sebelum menyatakan layanan pulih.

Installer menolak mesin yang tampak berisi layanan atau database yang sudah ada. Jika berhenti setelah membuat checkout atau database, jangan hapus data secara otomatis; periksa output dan minta bantuan untuk melanjutkan. Simpan kunci baru dan backup di luar VPS. Fitur Fintar, webhook dan Rust tetap perlu diuji sesuai fase selanjutnya. Script belum diuji pada VPS produksi.