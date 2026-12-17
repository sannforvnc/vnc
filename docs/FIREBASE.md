<!-- coderabbit-ai-generated:v1 -->

# Google untuk pelanggan

Aktifkan Google di Firebase Authentication → Sign-in method. Pilih email dukungan lalu tambahkan **zetavnc.zeetasi.cloud** ke Authorized domains dan sesuaikan pembatasan API key untuk origin pelanggan. Jangan aktifkan portal admin. Gunakan proyek uji terpisah untuk localhost. Cek login pada desktop dan ponsel.

Nilai publik di deployment/defaults/firebase.env disalin installer atau change-domain.sh bila kosong. Gunakan --force hanya untuk mengganti nilai Firebase kustom. VITE_FIREBASE_PROJECT_ID harus sama dengan FIREBASE_PROJECT_ID. Perubahan VITE_* memerlukan build ulang dengan variabel diekspor. Konfigurasi tidak lengkap menyembunyikan tombol; /api/config hanya berisi googleLogin. Tidak perlu service account, Analytics atau Firebase Storage.

Klien modular memakai popup dan penyimpanan memori, lalu keluar dari Firebase. Jika popup diblokir gunakan kode email. Tidak menggunakan signInWithRedirect lintas origin: [panduan redirect Firebase](https://firebase.google.com/docs/auth/web/redirect-best-practices). COOP same-origin-allow-popups dan sumber Firebase pada CSP hanya untuk /login dan /register pelanggan. Periksa konsol CSP setelah perubahan SDK.

Server memakai jose agar cukup memuat pemeriksa JWT dan JWKS publik Google, tanpa kredensial administratif. [Validasi Firebase](https://firebase.google.com/docs/auth/admin/verify-id-tokens): RS256, aud, iss, exp, iat, auth_time, sub, penyedia google.com dan email terverifikasi. Sesi aplikasi tetap cookie HttpOnly. Untuk akun lokal terverifikasi, konfirmasikan lewat kode email atau sandi. Pada akun belum terverifikasi, sandi dan token lama dibatalkan. 2FA tetap berlaku. Akun tanpa sandi dapat membuatnya melalui Lupa kata sandi.

Jangan upgrade ke Identity Platform tanpa meninjau [batas Firebase Authentication](https://firebase.google.com/docs/auth/limits) dan biaya: pada Spark dengan Identity Platform, Tier 1 memiliki batas 3.000 pengguna aktif harian.
