<!-- coderabbit-ai-generated:v1 -->

# Mengukur region

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:400ccba1a8d6b6f31854761695aa924700da0bc2e9ee2cfe3072eebbfc2b1a1b -->

Gunakan worker uji kosong, Docker Linux dan Node 24. Jalankan npm ci lalu bash deployment/scripts/emulator.sh dan bash game/build.sh. Jalankan scripts/bench-region.sh 2 untuk dua Orbit 240×320 dengan volume sementara. Naikkan N bertahap. Jangan memakai host pelanggan: pengujian memakan kapasitas di luar scheduler. BENCH_LEGACY=1 menambahkan controller loopback dengan protokol lama dan websockify (image sebelum migrasi).

## Hasil dua sesi Orbit

Sandbox Linux 4 vCPU bersama, RAM 8 GiB, Docker vfs, Ubuntu 22.04, OpenJDK 17. Batas memory/cpu/pids per kontainer tidak dapat dipasang di cgroup bersarang; hanya proses uji memakai wrapper Docker yang menghilangkan ketiga opsi itu. Isolasi jaringan tetap aktif. Angka per sesi ditulis sebagai sesi 1 / sesi 2. Versi awal a297655 (image f8e3bb4d8bb5), sesudahnya image 5715c06602cd.

| Jalur | RSS KiB | CPU idle % | p50 ms | p95 ms | KiB/detik | Update/detik |
|---|---:|---:|---:|---:|---:|---:|
| Lama lokal | 171836 / 171264 | 0,59 / 0,59 | 11,04 / 11,85 | 46,86 / 48,22 | 4476 / 3937 | 47,1 / 41,9 |
| Lama relay | sama | sama | 48,05 / 47,92 | 56,87 / 64,25 | 1887 / 2317 | 26,3 / 24,6 |
| Baru lokal | 130004 / 129988 | 0,59 / 0,59 | 15,93 / 16,05 | 43,64 / 41,76 | 487 / 490 | 56,0 / 56,4 |
| Baru langsung | sama | sama | 15,91 / 15,84 | 16,89 / 16,90 | 546 / 546 | 62,8 / 62,8 |
| Baru relay | sama | sama | 15,91 / 15,90 | 17,01 / 16,73 | 547 / 546 | 62,9 / 62,8 |

Semua rute di atas loopback. Relay lama memakai agen lokal dan websockify, relay baru memakai koneksi data terpisah dengan klien TCP NoDelay dan kontrol tiruan. Lokal memakai socat untuk perbandingan kedua image. Gerbang langsung memakai WebSocket tanpa TLS di mesin uji. Tidak ada WAN, browser, biaya TLS atau encoding Tight dalam angka tersebut. RSS hanya proses kontainer tanpa penonton, tidak termasuk agen host. CPU idle pada pengulangan pendek berubah-ubah. BENCH_JVM=1 menguji SerialGC dan pembatasan JIT/stack; RSS Java sekitar 57 MiB dibanding 62 MiB, belum cukup untuk menyatakan aman bagi game lain.

<!-- /coderabbit-ai-generated:v1 -->

Untuk mengukur lewat portal sesungguhnya, buat sesi Orbit uji di region tersebut. Jalankan scripts/bench-region.sh dengan variabel lingkungan ORBIT_WS (wss://portal/vnc/UUID), ORBIT_ORIGIN (https://portal), ORBIT_COOKIE dan ORBIT_PASSWORD dari akun uji di lingkungan privat. Untuk langsung ke worker gunakan URL /vnc dan ORBIT_TICKET baru dari akses sebagai pengganti cookie. Jangan masukkan rahasia ke riwayat shell atau log.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:cb0a87397209d3104636c30571c65b915e18d0f3460bf7e5723db6c18bb36b13 -->

CPU tanpa penonton memakai selisih tick selama 10 detik setelah pemanasan minimal 14 detik (6 detik × N bila lebih lama). RSS per proses bisa menghitung halaman bersama dua kali. Klien meminta encoding Raw, menekan 6 sebanyak 40 kali dan menunggu framebuffer update incremental, satu per tombol. updates/s adalah FPS pembaruan yang diterima, KiB/s menghitung payload RFB masuk. Latensi sampai pembaruan berikutnya tidak mengukur waktu menggambar di layar fisik atau ping game. Bandingkan hanya profil dan encoding yang sama. Ukur juga beban game sebenarnya dan sisakan ruang untuk OS sebelum menaikkan batas.

## Uji kepadatan enam sesi

Enam sesi Orbit tambahan pada mesin yang sama dengan satu sesi pratinjau di latar. Setiap sesi diuji 40 input. Kedua versi lulus 6/6; ini bukan batas maksimum. Nilai memori dan CPU adalah rata-rata enam sesi, sedangkan kolom lainnya menunjukkan rentang hasil antar-sesi.

| Jalur | RSS MiB | CPU idle % | p50 ms | p95 ms | KiB/detik | Update/detik |
|---|---:|---:|---:|---:|---:|---:|
| Lama relay | 168,3 | 0,53 | 43,52–54,58 | 65,09–75,75 | 1820–2060 | 19,9–24,2 |
| Baru langsung | 127,1 | 0,44 | 15,89–16,18 | 18,51–25,50 | 515–539 | 59,2–62,0 |
| Baru relay | 127,1 | 0,44 | 15,71–16,21 | 17,35–28,52 | 488–541 | 56,1–62,2 |

<!-- /coderabbit-ai-generated:v1 -->
