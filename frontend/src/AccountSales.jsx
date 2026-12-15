import React, { useEffect, useState } from "react";
import { Cloud, KeyRound } from "lucide-react";
const money = (n) => "Rp" + Number(n).toLocaleString("id-ID");
const status = {
  pending: "Menunggu pembayaran",
  delivered: "Tersedia",
  refunded: "Dana dikembalikan ke saldo",
};
function useLoad(api, path) {
  const [data, set] = useState(),
    [error, fail] = useState("");
  async function load() {
    try {
      set(await api(path));
      fail("");
    } catch (e) {
      fail(e.message);
    }
  }
  useEffect(() => {
    load();
  }, [path]);
  return [data, load, error];
}
export function AccountCatalog({ api, run, tell }) {
  const [rows, , err] = useLoad(api, "account-catalog"),
    [chosen, set] = useState(),
    [payment, choose] = useState("wallet"),
    [requestId, newId] = useState(crypto.randomUUID());
  return (
    <section className="shelf">
      <h1>Akun Cloud</h1>
      <p>
        Pilih produk yang disediakan admin. Periksa ketentuan provider dan
        detail akun sebelum membeli. Stok diserahkan setelah pembayaran
        terkonfirmasi.
      </p>
      <p>
        Jika login bermasalah, hubungi Bantuan dalam 10 menit setelah akses
        tersedia. Setelah itu tidak ada garansi dari ZetaVNC. Status trial dan
        pembatasan akun mengikuti penyedia.
      </p>
      {err && <p role="alert">{err}</p>}
      {!rows && !err && <p>Memuat produk…</p>}
      <div className="tiles">
        {rows?.map((p) => (
          <article key={p.id}>
            <Cloud />
            <h3>{p.name}</h3>
            <p>{p.description}</p>
            <p>
              {money(p.price)} · {p.stock} tersedia
            </p>
            <button
              disabled={!p.stock}
              onClick={() => {
                set(p);
                newId(crypto.randomUUID());
              }}
            >
              {p.stock ? "Pilih akun" : "Stok habis"}
            </button>
          </article>
        ))}
      </div>
      {rows?.length === 0 && <p>Belum ada produk tersedia.</p>}
      {chosen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const o = await api("account-order", {
                requestId,
                product: chosen.id,
                price: chosen.price,
                payment,
                terms: true,
              });
              location.assign(o.invoice ? "/payments" : "/my-accounts");
            });
          }}
        >
          <h2>
            Pesan {chosen.name} · {money(chosen.price)}
          </h2>
          <label>
            Pembayaran
            <select value={payment} onChange={(e) => choose(e.target.value)}>
              <option value="wallet">Saldo</option>
              <option value="qris">QRIS</option>
            </select>
          </label>
          <p>
            Jika stok terakhir habis saat QRIS terkonfirmasi, dana masuk ke
            saldo.
          </p>
          <label>
            <input required type="checkbox" /> Saya memahami batas garansi login
            10 menit dan risiko pembatasan oleh penyedia.
          </label>
          <button className="primary">Bayar</button>
          <button type="button" onClick={() => set(null)}>
            Batal
          </button>
        </form>
      )}
    </section>
  );
}
export function AccountOrders({ api, run, tell }) {
  const [rows, load, err] = useLoad(api, "account-orders"),
    [view, set] = useState();
  useEffect(() => {
    if (view) {
      const t = setTimeout(() => set(null), 30000);
      return () => clearTimeout(t);
    }
  }, [view]);
  return (
    <section className="shelf">
      <div className="between">
        <h2>Akun Saya</h2>
        <a className="btn" href="/cloud-accounts">
          Beli akun
        </a>
      </div>
      {err && <p role="alert">{err}</p>}
      {!rows && !err && "Memuat…"}
      {rows?.length === 0 && <p>Belum ada pesanan akun cloud.</p>}
      {rows?.map((o) => (
        <article className="card" key={o.id}>
          <KeyRound />
          <h3>{o.name}</h3>
          <p>
            {money(o.price)} ·{" "}
            {o.status === "pending" &&
            ["FAILED", "EXPIRED"].includes(o.invoice_status)
              ? "Pembayaran " +
                (o.invoice_status === "FAILED" ? "gagal" : "kedaluwarsa")
              : status[o.status]}{" "}
            · {new Date(o.created).toLocaleString("id-ID")}
          </p>
          {o.status === "pending" && <a href="/payments">Buka pembayaran</a>}
          {o.status === "delivered" && o.delivered_at && (
            <p>
              Akses tersedia sejak{" "}
              {new Date(o.delivered_at).toLocaleString("id-ID")}. Jika login
              bermasalah, <a href="/support">hubungi Bantuan</a> dalam 10 menit.
            </p>
          )}
          {o.status === "delivered" &&
            (view?.id === o.id ? (
              <>
                <p>
                  Login: <code>{view.login}</code>
                </p>
                <p>
                  Akses: <code>{view.secret}</code>
                </p>
                <p>{view.instructions}</p>
                <p>
                  Amankan akun dan ganti kata sandi sesuai ketentuan penyedia.
                </p>
                <button onClick={() => set(null)}>Tutup akses</button>
              </>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = e.currentTarget,
                    b = Object.fromEntries(new FormData(f));
                  f.reset();
                  run(async () => {
                    const data = await api("account-reveal", {
                      id: o.id,
                      ...b,
                    });
                    set({ id: o.id, ...data });
                    await load();
                  });
                }}
              >
                <input
                  name="password"
                  type="password"
                  required
                  placeholder="Kata sandi akun ZetaVNC"
                  autoComplete="current-password"
                />
                <input
                  name="otp"
                  placeholder="Kode 2FA jika aktif"
                  autoComplete="one-time-code"
                />
                <button>Lihat akses</button>
              </form>
            ))}
        </article>
      ))}
    </section>
  );
}
function ProductForm({ p = {}, api, run, tell, load }) {
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        const f = e.currentTarget,
          b = Object.fromEntries(new FormData(f));
        run(async () => {
          await api("account-sales/product", {
            ...b,
            id: p.id,
            price: b.price ? Number(b.price) : null,
            active: f.elements.active.checked,
          });
          f.reset();
          await load();
          tell("Produk tersimpan");
        });
      }}
    >
      <h3>{p.id ? "Ubah " + p.name : "Produk baru"}</h3>
      <input
        required
        name="name"
        maxLength="100"
        defaultValue={p.name}
        placeholder="Nama produk"
      />
      <textarea
        name="description"
        maxLength="600"
        defaultValue={p.description}
        placeholder="Keterangan dan batas produk"
      />
      <input
        name="price"
        type="number"
        min="1"
        max="10000000"
        defaultValue={p.price ?? ""}
        placeholder="Harga Rupiah"
      />
      <label>
        <input type="checkbox" name="active" defaultChecked={p.active} />{" "}
        Tampilkan
      </label>
      <input
        name="password"
        type="password"
        required
        autoComplete="current-password"
        placeholder="Kata sandi superadmin"
      />
      <input
        name="otp"
        autoComplete="one-time-code"
        placeholder="Kode 2FA jika aktif"
      />
      <button>Simpan produk</button>
    </form>
  );
}
export function AccountAdmin({ api, run, tell }) {
  const [data, load, err] = useLoad(api, "account-sales"),
    [items, setItems] = useState([]),
    [product, setProduct] = useState("");
  async function stocks(id) {
    setProduct(id);
    setItems(await api("account-sales/stock?product=" + id));
  }
  return (
    <section className="shelf">
      <h2>Penjualan akun cloud</h2>
      <p>
        Masukkan hanya akun yang boleh dialihkan. Akses stok dienkripsi dan
        hanya ditampilkan kepada pembeli setelah pembayaran.
      </p>
      {err && <p role="alert">{err}</p>}
      {!data && !err && "Memuat…"}
      {data && (
        <>
          <details>
            <summary>Tambah produk</summary>
            <ProductForm {...{ api, run, tell, load }} />
          </details>
          <div className="tiles">
            {data.products.map((p) => (
              <article key={p.id}>
                <h3>{p.name}</h3>
                <p>
                  {p.price ? money(p.price) : "Harga belum ditetapkan"} ·{" "}
                  {p.stock} stok · {p.active ? "Aktif" : "Nonaktif"}
                </p>
                <details>
                  <summary>Ubah produk</summary>
                  <ProductForm {...{ p, api, run, tell, load }} />
                </details>
                <details>
                  <summary>Tambah stok</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = e.currentTarget,
                        b = Object.fromEntries(new FormData(f));
                      run(async () => {
                        await api("account-sales/stock", {
                          ...b,
                          product: p.id,
                        });
                        f.reset();
                        await load();
                        tell("Stok ditambahkan");
                      });
                    }}
                  >
                    <input
                      name="login"
                      required
                      autoComplete="off"
                      placeholder="Email atau username cloud"
                    />
                    <input
                      name="secret"
                      required
                      type="password"
                      autoComplete="new-password"
                      placeholder="Password atau data akses"
                    />
                    <textarea
                      name="instructions"
                      placeholder="Petunjuk untuk pembeli"
                    />
                    <input
                      name="password"
                      type="password"
                      required
                      autoComplete="current-password"
                      placeholder="Kata sandi superadmin"
                    />
                    <input
                      name="otp"
                      autoComplete="one-time-code"
                      placeholder="Kode 2FA jika aktif"
                    />
                    <button>Tambah stok</button>
                  </form>
                </details>
                <button onClick={() => run(() => stocks(p.id))}>
                  Kelola stok
                </button>
                {product === p.id &&
                  items.map((i) => (
                    <form
                      key={i.id}
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = e.currentTarget,
                          b = Object.fromEntries(new FormData(f));
                        if (!confirm("Hapus stok yang belum terjual?")) return;
                        run(async () => {
                          await api("account-sales/remove", { ...b, id: i.id });
                          f.reset();
                          await stocks(p.id);
                          await load();
                          tell("Stok dihapus");
                        });
                      }}
                    >
                      <small>
                        {i.id} · {new Date(i.created).toLocaleString("id-ID")}
                      </small>
                      <input
                        name="password"
                        type="password"
                        required
                        placeholder="Kata sandi superadmin"
                      />
                      <input name="otp" placeholder="Kode 2FA jika aktif" />
                      <button>Hapus stok</button>
                    </form>
                  ))}
              </article>
            ))}
          </div>
          <h3>Pesanan terbaru</h3>
          {data.orders.length === 0
            ? "Belum ada pesanan."
            : data.orders.map((o) => (
                <p key={o.id}>
                  {o.name} · Pelanggan #{o.uid} ·{" "}
                  {o.status === "pending" &&
                  ["FAILED", "EXPIRED"].includes(o.invoice_status)
                    ? "Pembayaran " +
                      (o.invoice_status === "FAILED" ? "gagal" : "kedaluwarsa")
                    : status[o.status]}{" "}
                  · {money(o.price)}
                </p>
              ))}
        </>
      )}
    </section>
  );
}
