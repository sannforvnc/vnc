import React, { useState } from "react";

const workerScript =
  "https://raw.githubusercontent.com/sannforvnc/vnc/refs/heads/coderabbit/zetavnc-j2me-rental-platform/b3a08e2c/deployment/scripts/worker-install.sh";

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
    `bash -o pipefail -c 'curl -fsSL --retry 2 "${workerScript}" | sudo bash -s -- "${location.origin}" "${id}"'`;
  return (
    <article>
      <h3>Region VPS</h3>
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
            {r.name} ·{" "}
            {r.online
              ? "Online"
              : r.enrolled
                ? "Offline"
                : "Menunggu pendaftaran"}{" "}
            · Maks. {r.max_instances} sesi
            {r.detected_location && " · " + r.detected_location}
            {r.detected_ip && " · " + r.detected_ip}
            {r.enrolled && (
              <details>
                <summary>Aktifkan update otomatis di VPS yang sudah terpasang</summary>
                <p>Jalankan sekali di VPS worker dan tekan Enter saat diminta token agar memakai kredensial lama. Update berikutnya dijalankan saat tidak ada sesi aktif.</p>
                <pre>{command(r.id)}</pre>
              </details>
            )}
            {!r.enrolled && (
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
