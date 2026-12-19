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
      <Inventory {...{ api, run, rows }} />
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
function Inventory({ api, run, rows }) {
  const [items, set] = useState([]),
    [ip, search] = useState(""),
    [code, show] = useState(""),
    [error, setError] = useState("");
  const refresh = async () => set(await api("cloud/inventory"));
  useEffect(() => {
    if (code) {
      const t = setTimeout(() => show(""), 60000);
      return () => clearTimeout(t);
    }
  }, [code]);
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) run(refresh);
        else show("");
      }}
    >
      <summary>Inventaris · Tautkan VPS manual</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget,
            b = Object.fromEntries(new FormData(form)),
            id = e.nativeEvent.submitter.value;
          let end;
          if (id !== "sync") {
            end = new Date(b.end);
            if (
              !b.end ||
              !Number.isFinite(end.getTime()) ||
              end <= new Date()
            ) {
              setError("Isi tanggal dan jam kedaluwarsa yang masih berlaku.");
              form.elements.end.focus();
              return;
            }
            const price = Number(b.price);
            if (
              !b.price ||
              !Number.isInteger(price) ||
              price < 1 ||
              price > 1000000000
            ) {
              setError(
                "Isi harga per 30 hari dengan bilangan bulat antara 1 dan 1.000.000.000.",
              );
              form.elements.price.focus();
              return;
            }
          }
          setError("");
          form.elements.password.value = "";
          form.elements.otp.value = "";
          show("");
          run(async () => {
            const item = items[Number(id)];
            const result = await api(
              "cloud/inventory",
              id === "sync"
                ? { ...b, sync: true }
                : {
                    ...b,
                    account: item.account,
                    ip: item.ip,
                    remote: item.remote_id,
                    end: end.toISOString(),
                  },
            );
            show(result.code || "");
            await refresh();
          });
        }}
      >
        <select name="account">
          {rows
            .filter((a) => a.provider === "civo")
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
        </select>
        <input
          name="password"
          type="password"
          required
          placeholder="Sandi admin"
        />
        <input name="otp" required placeholder="Kode 2FA" />
        <button value="sync">Sinkronkan semua region</button>
        <input
          placeholder="Cari IP"
          value={ip}
          onChange={(e) => search(e.target.value)}
        />
        <input
          type="email"
          name="email"
          placeholder="Email pemilik · kosongkan untuk kode"
        />
        <label>
          Kedaluwarsa VPS (tanggal dan jam mendatang)
          <input
            type="datetime-local"
            name="end"
            aria-describedby="inventory-help"
          />
        </label>
        <label>
          Harga per 30 hari (Rp)
          <input
            type="number"
            name="price"
            placeholder="Contoh: 50000"
            aria-describedby="inventory-help"
          />
        </label>
        <p id="inventory-help">
          Isi kedaluwarsa dan harga untuk membuat kode atau menautkan VPS.
          Kosongkan email untuk mendapatkan kode.
        </p>
        {error && <p role="alert">{error}</p>}
        {code && (
          <p>
            Kode sekali pakai · berlaku 15 menit: <code>{code}</code>
          </p>
        )}
        {items.map((o, i) =>
          !ip || o.ip?.includes(ip) ? (
            <article key={i}>
              {o.hostname} · {o.region} · {o.slug} · {o.ip} · {o.state} ·{" "}
              {o.tags?.join(", ")}
              {o.uid
                ? " • Pelanggan #" + o.uid
                : o.state === "active" &&
                  o.ip && <button value={i}>Tautkan / buat kode</button>}
            </article>
          ) : null,
        )}
      </form>
    </details>
  );
}
