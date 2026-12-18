import { RegionSSH, Settings } from "./RegionSSH";
import React, { useState } from "react";

const workerScripts =
  "https://raw.githubusercontent.com/sannforvnc/vnc/refs/heads/coderabbit/fix-package-activation/6ac1678d/deployment/scripts";

export default function RegionSetup({ regions = [], request, reload }) {
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function create(path, data) {
    setBusy(true);
    setError("");
    try {
      setInvite(await request(path, data));
      await reload?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const command = (id) =>
    `bash -o pipefail -c 'curl -fsSL --retry 2 "${workerScripts}/worker-install.sh" | sudo bash -s -- "${location.origin}" "${id}"'`;
  const update = `bash -o pipefail -c 'curl -fsSL --retry 2 "${workerScripts}/worker-update.sh" | sudo bash -s -- --controller "${location.origin}" --enable-game-network'`;
  return (
    <article>
      <h3>Region VPS</h3>
      <RegionSSH request={request} reload={reload} />
      <h4>Pairing manual</h4>
      <p>
        Tambahkan worker untuk membagi beban sesi. Lokasi dan IP terlihat
        setelah worker terhubung.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create("regions", Object.fromEntries(new FormData(e.currentTarget)));
        }}
      >
        <label>
          Nama region
          <input
            name="name"
            maxLength={60}
            placeholder="Contoh: Jakarta 2"
            required
          />
        </label>
        <label>
          Batas sesi bersamaan
          <input
            name="capacity"
            type="number"
            min={1}
            max={100}
            defaultValue={5}
            required
          />
        </label>
        <button disabled={busy}>Tambah region</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {invite && (
        <section>
          <p>
            Jalankan perintah ini di terminal VPS baru. Saat diminta, tempel
            token sekali pakai di bawah (berlaku dua jam).
          </p>
          <pre>{command(invite.id)}</pre>
          <label>
            Token worker
            <input readOnly value={invite.token} />
          </label>
          <button onClick={() => setInvite(null)}>Sembunyikan token</button>
        </section>
      )}
      <ul>
        <li>Server utama · Lokal</li>
        {regions.map((r) => (
          <li key={r.id}>
            <Settings region={r} request={request} reload={reload} />
            {r.name} ·{" "}
            {r.online
              ? "Online"
              : r.enrolled
                ? "Offline"
                : "Menunggu pendaftaran"}{" "}
            · Maks. {r.max_instances} sesi
            {r.detected_location && " · " + r.detected_location}
            {r.detected_ip && " · " + r.detected_ip}
            {r.online && r.lag != null && " · Relay " + r.lag + " ms"}
            {r.online && (
              <p>
                Jaringan game:{" "}
                {r.network === "ready"
                  ? "firewall terverifikasi"
                  : r.network === "blocked"
                    ? "firewall belum lolos pemeriksaan"
                    : r.network === "off"
                      ? "nonaktif"
                      : "belum dilaporkan oleh worker"}
              </p>
            )}
            {r.enrolled && (
              <details>
                <summary>Perbarui worker dan aktifkan jaringan game</summary>
                <p>
                  Jalankan di VPS worker saat tidak ada sesi aktif. Hanya
                  template publik yang diizinkan admin yang bisa memakai
                  jaringan.
                </p>
                <pre>{update}</pre>
              </details>
            )}
            {!r.enrolled && !r.managed && (
              <button
                disabled={busy}
                onClick={() => create("regions/invite", { id: r.id })}
              >
                Token baru
              </button>
            )}
          </li>
        ))}
      </ul>
    </article>
  );
}
