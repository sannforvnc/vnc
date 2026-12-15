import React, { useState, useEffect } from "react";
export default function Edge({ api, run, tell }) {
  const [d, set] = useState();
  const load = () => api("cloud/edge").then(set);
  useEffect(() => {
    load().catch((e) => tell(e.message));
  }, []);
  if (!d) return null;
  function change(enabled) {
    run(async () => {
      await api("cloud/edge", { enabled });
      await load();
      tell("Menunggu layanan sinkronisasi VPS");
    });
  }
  return (
    <details>
      <summary>Keamanan & Cloudflare</summary>
      <p>
        Mode origin: {d.active ? "Cloudflare" : "langsung"} · {d.ranges}{" "}
        jaringan ·{" "}
        {d.applied
          ? new Date(d.applied).toLocaleString("id-ID")
          : "belum disinkronkan"}
      </p>
      <p>
        Permintaan ini:{" "}
        {d.proxied ? "melalui Cloudflare" : "langsung atau belum terkonfirmasi"}{" "}
        · Turnstile {d.bot ? "aktif" : "nonaktif"}
      </p>
      <p>
        Pasang timer origin terlebih dahulu. Aktifkan proxy untuk kedua portal
        dengan TLS Full (strict). Pisahkan alamat Viewer DNS-only. Saat ada
        lonjakan, aktifkan Under Attack di dasbor Cloudflare dan periksa akses
        API.
      </p>
      <button
        onClick={() => {
          if (
            d.enabled ||
            confirm(
              "Proxy kedua domain sudah aktif? Akses langsung akan ditolak.",
            )
          )
            change(!d.enabled);
        }}
      >
        {d.enabled ? "Nonaktifkan" : "Aktifkan"} mode Cloudflare
      </button>
      <button onClick={() => change(d.enabled)}>Perbarui rentang</button>
      <button onClick={() => run(load)}>Muat status</button>
      <button
        onClick={() => {
          const message = prompt("Pengumuman publik tanpa data internal");
          if (message)
            run(async () => {
              await api("cloud/update", { message });
              tell("Pengumuman diterbitkan");
            });
        }}
      >
        Umumkan perawatan
      </button>
    </details>
  );
}
