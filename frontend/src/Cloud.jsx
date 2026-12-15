import Pricing from "./Pricing";
import React, { useEffect, useState } from "react";
export default function Cloud({ api, run, tell }) {
  const [rows, set] = useState([]),
    [edit, select] = useState({}),
    [info, show] = useState();
  const load = async () => set(await api("cloud/accounts"));
  useEffect(() => {
    run(load);
  }, []);
  return (
    <section className="cloud stack">
      <Pricing {...{ api, run, tell }} />
      <h2>Provider VPS</h2>
      <form
        className="card"
        key={edit.id || 0}
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget,
            b = Object.fromEntries(new FormData(f));
          run(async () => {
            await api("cloud/accounts", {
              ...b,
              id: edit.id,
              active: f.elements.active.checked,
            });
            f.reset();
            select({});
            await load();
            tell("Akun tersimpan. Sinkronkan katalog.");
          });
        }}
      >
        <h3>Civo · {edit.label || "Tambah akun"}</h3>
        {Object.entries({
          label: "Nama akun",
          regions: "Kode region, pisahkan dengan koma",
          max_instances: "Maksimum VPS",
          budget: "Batas USD / bulan",
          weight: "Bobot",
        }).map(([k, v]) => (
          <label key={k}>
            {v}
            <input
              name={k}
              required
              defaultValue={edit[k] ?? (k === "weight" ? 1 : "")}
            />
          </label>
        ))}
        <label>
          API key {edit.mask}
          <input
            type="password"
            name="token"
            required={!edit.id}
            autoComplete="new-password"
          />
        </label>
        <label>
          Password superadmin
          <input
            type="password"
            name="password"
            required
            autoComplete="current-password"
          />
        </label>
        <label>
          <input
            type="checkbox"
            name="active"
            defaultChecked={edit.status === "active"}
          />
          Aktif
        </label>
        <button className="primary">Simpan akun</button>
      </form>
      {rows.map((a) => (
        <article className="card" key={a.id}>
          <h3>
            {a.label} · {a.mask}
          </h3>
          <p>
            {a.status === "active" ? "Aktif" : "Nonaktif"} ·{" "}
            {a.regions.join(", ")} · Sisa kuota{" "}
            {a.quota?.instance_count ?? "belum diperiksa"}
          </p>
          <button onClick={() => select(a)}>Ubah</button>
          {["test", "sync"].map((k) => (
            <button
              key={k}
              onClick={() =>
                run(async () => {
                  show(await api("cloud/" + k, { id: a.id }));
                  await load();
                })
              }
            >
              {k === "test" ? "Tes koneksi" : "Sinkronkan"}
            </button>
          ))}
        </article>
      ))}
      {info && (
        <p>
          Koneksi berhasil · {info.quota.instance_count} slot ·{" "}
          {info.regions.map((x) => x.code).join(", ")} · Komputasi Ubuntu
        </p>
      )}
    </section>
  );
}
