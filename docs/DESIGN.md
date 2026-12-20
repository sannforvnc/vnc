<!-- coderabbit-ai-generated:v1 -->

# Desain ZetaVNC

Portal memakai latar slate terang, kartu putih dengan border tipis, aksi indigo, status hijau dan teks slate. Mode gelap mengikuti pengaturan perangkat; pilihan tema disimpan di perangkat. Token warna ada di frontend/src/redesign.css dan tipografi memakai Plus Jakarta Sans.

Beranda memperkenalkan layanan dan panduan; setelah masuk, navigasi desktop dan dock ponsel mengarah ke halaman utama. Kartu pilihan dipakai untuk metode pembayaran dan region. Halaman pembayaran menampilkan nominal, batas metode, keterangan biaya dan instruksi invoice. Biaya Fintar yang belum diketahui tidak diperkirakan; jumlah sebenarnya ditampilkan pada invoice.

Player memakai stylesheet terpisah agar area sentuh tidak ditutupi dekorasi. Target kontrol 44 piksel dan indikator fokus ditetapkan pada komponen portal; pengujian aksesibilitas menyeluruh masih diperlukan.

Pratinjau di docs/screens menggunakan data contoh dan tidak membuktikan status atau harga produksi. Pemulihan VPS, webhook Fintar, dan penggantian backend Rust adalah pekerjaan terpisah yang masih harus diverifikasi. Beberapa dialog konfirmasi bawaan browser dan halaman lama masih perlu disesuaikan dengan sistem komponen baru.