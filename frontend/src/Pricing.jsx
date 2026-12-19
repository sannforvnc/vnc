import React, { useState, useEffect } from "react";
export default function Pricing({ api, run, tell }) {
  const [d, set] = useState(),
    load = () => api("cloud/catalog").then(set);
  useEffect(() => {
    load().catch((e) => tell(e.message));
  }, []);
  if (!d) return <p>Memuat harga…</p>;
  function submit(path, extra = {}) {
    return (e) => {
      e.preventDefault();
      const form = e.currentTarget,
        b = Object.fromEntries(new FormData(form));
      for (const el of form.elements)
        if (el.type === "checkbox") b[el.name] = el.checked;
      run(async () => {
        await api("cloud/" + path, { ...b, ...extra });
        await load();
        tell("Pengaturan tersimpan");
      });
    };
  }
  const { policy: p, fx } = d,
    spend = d.usage.reduce((n, x) => n + x.spend, 0);
  return (
    <>
      <article className="card">
        <h3>{p.paused ? "Penjualan dijeda" : "Penjualan aktif"}</h3>
        <button
          className="danger"
          onClick={() =>
            run(async () => {
              await api("cloud/pause", {});
              await load();
            })
          }
        >
          Hentikan semua provisioning
        </button>
        <p>
          Cadangan biaya USD {spend.toFixed(2)} / {p.budget}{" "}
          {spend >= 0.8 * p.budget ? "· Peringatan batas belanja" : ""}
        </p>
        <form key={String(p.paused)} onSubmit={submit("policy")}>
          {Object.entries({
            margin: "Margin minimum (%)",
            budget: "Batas global USD/bulan",
            hourly: "VPS baru per jam",
            per_user: "VPS per pelanggan",
            grants: "Gratis per admin/hari",
          }).map(([k, v]) => (
            <label key={k}>
              {v}
              <input name={k} type="number" defaultValue={p[k]} required />
            </label>
          ))}
          <label>
            <input name="paused" type="checkbox" defaultChecked={p.paused} />{" "}
            Jeda penjualan
          </label>
          <label>
            <input name="review" type="checkbox" defaultChecked={p.review} />{" "}
            Tinjau pesanan besar pertama (≥16 GB)
          </label>
          <button>Simpan batas</button>
        </form>
        <p>
          {fx
            ? `USD 1 = Rp${fx.rate} · ${fx.source} · ${new Date(fx.created).toLocaleString("id-ID")}`
            : "Kurs belum ditetapkan"}
        </p>
        <form onSubmit={submit("fx")}>
          <input required name="rate" type="number" placeholder="IDR per USD" />
          <input name="source" required placeholder="Sumber kurs" />
          <button>Perbarui kurs</button>
        </form>
      </article>
      <details className="card">
        <summary>Paket & margin</summary>
        {d.maps.map((m) => (
          <p key={m.plan + ":" + m.account}>
            {m.name} · #{m.account} · biaya Rp{m.quote.cost} · harga Rp{m.price}{" "}
            · laba Rp{m.quote.profit} {!m.quote.ok ? "⚠ Di bawah margin" : ""}
          </p>
        ))}
        {d.plans.map((x) => (
          <form
            key={x.id}
            onSubmit={(e) => {
              const [account, slug] = JSON.parse(
                e.currentTarget.elements.size.value,
              );
              submit("plan", { id: x.id, account, slug })(e);
            }}
          >
            <label>
              Nama paket
              <input name="name" defaultValue={x.name} required />
            </label>
            <input type="number" name="price" defaultValue={x.price} required />
            <select name="unit" required defaultValue={x.unit || ""}>
              <option value="">Perlu ditetapkan</option>
              <option value="day">Hari</option>
              <option value="week">Minggu</option>
              <option value="month">30 hari</option>
            </select>
            <select name="size" required>
              <option value="">Pilih ukuran provider</option>
              {d.sizes
                .filter((s) => s.ram_mb === x.ram_mb && s.vcpu === x.vcpu)
                .map((s) => (
                  <option
                    key={s.account + s.slug}
                    value={JSON.stringify([s.account, s.slug])}
                  >
                    #{s.account} · {s.slug} · {s.disk_gb} GB
                  </option>
                ))}
            </select>
            <input
              type="number"
              step="0.000001"
              name="cost"
              placeholder="Biaya USD"
              required
            />
            <select name="period">
              <option value="hour">Per jam</option>
              <option value="month">Per bulan</option>
            </select>
            <input
              name="reason"
              placeholder="Alasan jika menyimpang dari margin"
            />
            <label>
              <input name="active" type="checkbox" defaultChecked={x.active} />
              Aktif
            </label>
            <button>Simpan paket</button>
          </form>
        ))}
      </details>
      <details className="card">
        <summary>Lokasi dan sistem operasi</summary>
        {[...d.regions, ...d.images].map((x) => (
          <form
            key={[x.account, x.code || x.region, x.image].join(":")}
            onSubmit={submit("publish", {
              account: x.account,
              region: x.code || x.region,
              image: x.image,
            })}
          >
            <p>
              #{x.account} · {x.code || x.region} ·{" "}
              {x.available ? "Tersedia" : "Tidak tersedia"}
            </p>
            <input name="name" defaultValue={x.name} />
            <input name="position" type="number" defaultValue={x.position} />
            <label>
              <input
                name="visible"
                type="checkbox"
                defaultChecked={x.visible}
              />
              Tampilkan
            </label>
            <button>Simpan</button>
          </form>
        ))}
      </details>
    </>
  );
}
