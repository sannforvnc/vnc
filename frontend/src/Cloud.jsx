import Edge from "./Edge";
import { Fleet } from "./Products";
import Pricing from "./Pricing";
import React, { useEffect, useState } from "react";
export default function Cloud({ api, run, tell }) {
  const [provider, choose] = useState("civo");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [revision, refresh] = useState(0);
  const [rows, set] = useState([]),
    [edit, select] = useState({}),
    [info, show] = useState();
  const load = async () => set(await api("cloud/accounts"));
  useEffect(() => {
    run(load);
  }, []);
  return (
    <section className="cloud stack">
      <h2>Hubungkan Civo</h2>
      <p>
        Setelah token diperiksa, ukuran, lokasi dan OS yang tersedia akan
        disinkronkan otomatis. Harga dan durasi yang belum ditentukan belum bisa
        dijual.
      </p>
      <p>
        Harga di bawah biaya provider tetap dapat dijual pada katalog otomatis.
        Pantau biaya untuk menghindari kerugian.
      </p>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget,
            b = Object.fromEntries(new FormData(f));
          run(async () => {
            const result = await api("cloud/connect-civo", b);
            f.reset();
            await load();
            refresh((x) => x + 1);
            tell(
              `Civo terhubung: ${result.sizes} ukuran, ${result.regions} lokasi`,
            );
          });
        }}
      >
        <label>
          API token Civo
          <input
            name="token"
            type="password"
            autoComplete="new-password"
            required
          />
        </label>
        <label>
          Kata sandi superadmin
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
        </label>
        <button className="primary">Hubungkan dan sinkronkan</button>
      </form>
      <h2>Provider VPS</h2>
      <details
        open={advancedOpen}
        onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
      >
        <summary>Pengaturan provider lanjutan</summary>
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
                provider,
                id: edit.id,
                active: f.elements.active.checked,
              });
              f.reset();
              select({});
              choose("civo");
              await load();
              tell("Akun tersimpan. Sinkronkan katalog.");
            });
          }}
        >
          <h3>{edit.label || "Tambah akun"}</h3>
          <label>
            Provider
            <select
              disabled={!!edit.id}
              value={provider}
              onChange={(e) => choose(e.target.value)}
            >
              {[
                "civo",
                "digitalocean",
                "linode",
                "vultr",
                "hetzner",
                "lightsail",
              ].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          {provider !== "civo" && (
            <p>Hanya untuk tes koneksi. Penjualan belum tersedia.</p>
          )}
          {provider === "lightsail" && (
            <label>
              Access key ID
              <input name="accessKeyId" autoComplete="off" />
            </label>
          )}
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
            {provider === "lightsail" ? "Secret access key" : "API key / token"}{" "}
            {edit.mask}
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
              disabled={provider !== "civo"}
              defaultChecked={edit.status === "active"}
            />
            Aktif
          </label>
          <button className="primary">Simpan akun</button>
        </form>
      </details>
      {rows.map((a) => (
        <article className="card" key={a.id}>
          <h3>
            {a.provider} #{a.id} · {a.label} · {a.mask}
          </h3>
          <p>
            {a.status === "active" ? "Aktif" : "Nonaktif"} ·{" "}
            {a.regions.join(", ")} · Sisa kuota{" "}
            {a.quota?.instance_count ?? "belum diperiksa"}
          </p>
          <button
            onClick={() => {
              select(a);
              choose(a.provider);
              setAdvancedOpen(true);
            }}
          >
            Ubah
          </button>
          {(a.provider === "civo" ? ["test", "sync"] : ["test"]).map((k) => (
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
      <details>
        <summary>Pengaturan harga dan batas belanja</summary>
        <Pricing key={revision} {...{ api, run, tell }} />
      </details>
      <details>
        <summary>Pesanan, VPS gratis dan laporan</summary>
        <Fleet admin {...{ api, run, tell }} />
      </details>
      <details>
        <summary>Keamanan dan Cloudflare</summary>
        <Edge {...{ api, run, tell }} />
      </details>
      {info && (
        <p>
          Koneksi berhasil · {info.quota.instance_count ?? "belum diketahui"}{" "}
          slot · {info.regions.map((x) => x.code).join(", ")}
        </p>
      )}
    </section>
  );
}
