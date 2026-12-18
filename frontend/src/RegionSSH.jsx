import React, { useState } from "react";
export function RegionSSH({ region: r, request, reload }) {
  const [proof, pin] = useState(null),
    [log, report] = useState([]),
    [busy, lock] = useState(false),
    [privateKey, useKey] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget,
      data = Object.fromEntries(new FormData(form));
    report([]);
    lock(true);
    try {
      if (!r && !proof) {
        const result = await request("regions/ssh/fingerprint", data);
        pin(result);
        return;
      }
      if (
        r &&
        ["uninstall", "restart", "update"].includes(data.action) &&
        !confirm("Lanjutkan " + data.action + " pada " + r.name + "?")
      )
        return;
      for (const field of ["secret", "otp", "password"])
        if (form.elements[field]) form.elements[field].value = "";
      const pending = fetch("/api/regions/ssh/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...data,
          ...proof,
          action: r ? data.action : "create",
          id: r?.id,
          network: !!data.network,
          public: !!data.public,
          zram: !!data.zram,
          keyonly: !!data.keyonly,
          privateKey: !!data.privateKey,
        }),
      });
      const creating = !!data.secret;
      delete data.secret;
      delete data.password;
      delete data.otp;
      const response = await pending;
      if (!response.ok) throw Error((await response.json()).error);
      const reader = response.body
        .pipeThrough(new TextDecoderStream())
        .getReader();
      let buffer = "",
        finished = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = (buffer + value).split("\n");
        buffer = lines.pop();
        for (const line of lines)
          if (line.startsWith("data: ")) {
            const msg = JSON.parse(line.slice(6));
            report((l) => [...l, msg.step]);
            finished = msg.state !== "running";
          }
      }
      if (!finished)
        throw Error("Koneksi terputus. Cek status sebelum mencoba lagi.");
      await reload?.();
    } catch (err) {
      report((l) => [...l, err.message]);
    } finally {
      lock(false);
      for (const field of ["secret", "otp", "password"])
        if (form.elements[field]) form.elements[field].value = "";
      if (proof) pin(null);
    }
  }
  return (
    <details>
      <summary>{r ? "Kelola lewat SSH" : "Tambah region lewat SSH"}</summary>
      <form onSubmit={submit} autoComplete="off">
        {!r && (
          <>
            <p>
              Gunakan VPS khusus yang kosong. Pemasangan mengatur Docker, UFW,
              SSH layanan dan HTTPS. Arahkan DNS A langsung ke VPS.
            </p>
            <fieldset disabled={!!proof}>
              <label>
                IPv4 publik
                <input name="host" required />
              </label>
              <label>
                Port SSH
                <input
                  name="port"
                  type="number"
                  required
                  min="1"
                  max="65535"
                  defaultValue="22"
                />
              </label>
              <label>
                Pengguna SSH
                <input name="username" required defaultValue="root" />
              </label>
            </fieldset>
            <label>
              Nama region
              <input name="name" required maxLength="60" />
            </label>
            <label>
              Domain worker
              <input
                name="domain"
                placeholder="r-jakarta.example.org"
                required
              />
            </label>
            <label>
              Maksimum sesi
              <input
                type="number"
                name="limit"
                min="1"
                max="100"
                defaultValue="5"
                required
              />
            </label>
            <label>
              Catatan provider
              <input name="note" maxLength="200" />
            </label>
            <label>
              <input name="network" type="checkbox" /> Jaringan terbatas untuk
              template game online yang diizinkan
            </label>
            <label>
              <input name="zram" type="checkbox" /> Pasang zram dan swappiness
              60 (opsional)
            </label>
            <label>
              <input name="public" type="checkbox" /> RealVNC publik tanpa
              enkripsi · port 25000–25099 (DNS-only)
            </label>
          </>
        )}
        {r && (
          <label>
            Tindakan
            <select name="action">
              <option value="test">Tes koneksi</option>
              <option value="log">Log layanan</option>
              {r.draining && (
                <>
                  <option value="install">Coba lagi / pasang ulang</option>
                  <option value="rotate">Rotasi kunci SSH</option>
                  <option value="restart">Restart agen</option>
                  <option value="update">Perbarui</option>
                  <option value="uninstall">Rollback / hapus agen</option>
                </>
              )}
            </select>
          </label>
        )}
        {proof ? (
          <>
            <p>Cocokkan dengan konsol VPS sebelum melanjutkan.</p>
            <code style={{ overflowWrap: "anywhere" }}>{proof.pin}</code>
            <label>
              <input type="checkbox" required /> Sidik jari cocok
            </label>
            <label>
              Password SSH atau kunci privat
              {privateKey ? (
                <textarea name="secret" autoComplete="off" required />
              ) : (
                <input
                  name="secret"
                  type="password"
                  autoComplete="off"
                  required
                />
              )}
            </label>
            <label>
              <input
                type="checkbox"
                name="privateKey"
                checked={privateKey}
                onChange={(e) => useKey(e.target.checked)}
              />{" "}
              Gunakan kunci privat
            </label>
            {privateKey && (
              <label>
                <input name="keyonly" type="checkbox" /> Matikan login SSH
                dengan password untuk semua pengguna. Saya sudah menguji login
                kunci terpisah dan punya konsol pemulihan.
              </label>
            )}
            <button type="button" disabled={busy} onClick={() => pin(null)}>
              Ubah VPS
            </button>
          </>
        ) : (
          <>
            <label>
              Password admin
              <input name="password" type="password" required />
            </label>
            <label>
              Kode 2FA baru
              <input
                name="otp"
                inputMode="numeric"
                pattern="[0-9]{6}"
                required
              />
            </label>
          </>
        )}
        <button disabled={busy}>
          {busy
            ? "Memproses…"
            : r
              ? "Jalankan"
              : proof
                ? "Pasang region"
                : "Periksa sidik jari"}
        </button>
      </form>
      <ol aria-live="polite">
        {log.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ol>
    </details>
  );
}
export function Settings({ region: r, request, reload }) {
  const [error, tell] = useState("");
  return (
    <>
      <details>
        <summary>
          Pengaturan ·{" "}
          {r.draining
            ? "Drain"
            : r.direct && r.gateway_host
              ? "Langsung"
              : "Relay"}{" "}
          · {r.used} aktif
        </summary>
        {r.online && (
          <p>
            {r.cpu} CPU · beban {r.load} · {Math.round(r.free / 1048576)} MiB
            tersedia · saran {r.suggested} sesi
          </p>
        )}
        {r.history?.length > 0 &&
          [
            ["load", "Beban CPU"],
            ["ram", "RAM MiB"],
            ["traffic", "Jaringan KiB/detik"],
          ].map(([field, label]) => {
            const values = r.history.map((sample) => sample[field]);
            const peak = Math.max(1, ...values);
            return (
              <figure key={field}>
                <figcaption>
                  {label} · {values.at(-1)}
                </figcaption>
                <svg
                  viewBox="0 0 300 40"
                  width="100%"
                  height="40"
                  role="img"
                  aria-label={label}
                >
                  <polyline
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    points={values
                      .map((n, i) => [i * 5, 39 - (38 * n) / peak].join(","))
                      .join(" ")}
                  />
                </svg>
              </figure>
            );
          })}
        <p>{r.provider_note}</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const data = Object.fromEntries(new FormData(e.currentTarget));
            try {
              await request("regions/settings", {
                ...data,
                id: r.id,
                drain: !!data.drain,
              });
              tell("Tersimpan");
              await reload?.();
            } catch (err) {
              tell(err.message);
            }
          }}
        >
          <label>
            Domain gerbang HTTPS
            <input
              name="host"
              readOnly={r.managed}
              defaultValue={r.gateway_host || ""}
            />
          </label>
          <label>
            Batas sesi
            <input
              name="limit"
              type="number"
              required
              min="1"
              max="100"
              defaultValue={r.max_instances}
            />
          </label>
          <label>
            <input type="checkbox" name="drain" defaultChecked={r.draining} />{" "}
            Drain · tolak sesi baru
          </label>
          <button>Simpan</button>
          {error}
        </form>
      </details>
      {r.managed && <RegionSSH region={r} request={request} reload={reload} />}
    </>
  );
}
