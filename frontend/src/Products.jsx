import { PaymentChoice } from "./Payments";
import React, { useState, useEffect } from "react";
import {
  Cloud,
  ArrowUpRight,
  MapPin,
  Gamepad2,
  Server,
  ShieldCheck,
  ArrowRight,
  Globe2,
  Sparkles,
} from "lucide-react";
import "./products.css";
const money = (n) => "Rp" + n.toLocaleString("id-ID"),
  period = { day: "hari", week: "minggu", month: "30 hari" };
const terms =
  "Infrastruktur disediakan oleh mitra cloud pihak ketiga. Garansi aktivasi 10 menit sejak siap. Laporkan kendala login dari VPS Saya. Jika penyediaan gagal, dana kembali ke saldo. Setelah 10 menit berlaku SLA provider. Dilarang mining, DDoS, pemindaian, spam, phishing dan konten ilegal. Pelanggaran dapat menyebabkan penangguhan. Cadangkan data sebelum masa sewa berakhir; server dihapus setelah tenggang 24 jam.";
function useData(api, path, interval) {
  const [v, set] = useState(),
    [err, error] = useState("");
  async function load() {
    try {
      set(await api(path));
      error("");
      return true;
    } catch (e) {
      error(e.message);
    }
  }
  useEffect(() => {
    let timer,
      stopped = false,
      delay = interval;
    async function poll() {
      const success = await load();
      if (stopped || !interval) return;
      delay = success ? interval : Math.min(120000, delay * 2);
      timer = setTimeout(poll, delay);
    }
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [path]);
  return [v, load, err];
}
function Status({ api, full }) {
  const [v, , err] = useData(api, "status", 30000);
  return (
    <section className="shelf region-status">
      <div className="section-heading">
        <div>
          <small>LOKASI LAYANAN</small>
          <h2>Region tersedia</h2>
          <p>Pilih lokasi untuk memulai sesi.</p>
        </div>
        {!full && (
          <a href="/status">
            Lihat semua <ArrowUpRight />
          </a>
        )}
      </div>
      {err ? (
        <p role="alert">{err}</p>
      ) : !v ? (
        <p>Memuat region…</p>
      ) : (
        <div className="region-list">
          {v.regions.length ? (
            v.regions.map((r) => (
              <article key={r.id || "utama"} className="region-card">
                <span className="region-icon">
                  <Globe2 />
                </span>
                <strong>{r.name}</strong>
                <span
                  className={
                    "availability " + (r.status === "Online" ? "available" : "")
                  }
                >
                  {r.status === "Online" ? "Tersedia" : "Tidak tersedia"}
                </span>
              </article>
            ))
          ) : (
            <p>Belum ada region yang tersedia.</p>
          )}
        </div>
      )}
      {full && (
        <>
          <h3>Insiden & perawatan</h3>
          {v?.updates?.length ? (
            v.updates.map((u) => (
              <p key={u.created}>
                {new Date(u.created).toLocaleString("id-ID")} · {u.message}
              </p>
            ))
          ) : (
            <p>Belum ada pengumuman.</p>
          )}
        </>
      )}
    </section>
  );
}
export function Catalog({ path, Logo, ...props }) {
  return (
    <main className="store landing landing-catalog">
      <div className="between storeNav">
        <Logo />
        <a href="/j2me">Emulator</a>
        <a href="/vps">VPS Cloud</a>
        <a href="/cloud-accounts">Akun Cloud</a>
        <a href="/status">Status</a>
        <a href="/login" className="btn primary">
          Masuk
        </a>
      </div>
      {path === "status" ? (
        <Status full {...props} />
      ) : path === "vps" ? (
        <>
          <h1>VPS Cloud</h1>
          <p>
            Pilih paket, lokasi dan sistem operasi, lalu bayar dengan QRIS, VA,
            atau saldo. Verifikasi kontak melalui Bantuan sebelum memesan.
          </p>
          <a className="btn" href="/my-vps">
            VPS Saya →
          </a>
          <Shop {...props} />
          <details>
            <summary>Bagaimana cara mengelola VPS?</summary>Setelah aktif, buka
            VPS Saya untuk melihat status dan kontrol yang tersedia. Hubungi
            bantuan untuk akses koneksi.
          </details>
        </>
      ) : (
        <>
          <section className="intro">
            <div className="intro-copy">
              <small className="hero-kicker">
                <Sparkles /> RUANG BERMAINMU, DI MANA SAJA
              </small>
              <h1>
                Game favoritmu, <span>selalu siap dimainkan.</span>
              </h1>
              <p>
                Mainkan game Java di browser atau kelola server virtualmu
                sendiri. Pilih layanan yang kamu butuhkan dan mulai dari sini.
              </p>
              <div className="landing-actions">
                <a className="btn primary" href="/register">
                  Mulai sekarang <ArrowUpRight />
                </a>
                <a className="btn" href="#video-panduan">
                  Tonton tutorial ↓
                </a>
                <a className="btn" href="#layanan">
                  Lihat layanan
                </a>
              </div>
              <div className="landing-note">
                <ShieldCheck /> Mudah diakses dari browser, kapan saja.
              </div>
            </div>
            <div className="hero-art" aria-hidden="true">
              <div className="orbit orbit-one"></div>
              <div className="orbit orbit-two"></div>
              <div className="art-window">
                <div className="art-head">
                  <i></i>
                  <i></i>
                  <i></i>
                  <span>RUANG MAIN</span>
                </div>
                <div className="art-content">
                  <div className="art-icon">
                    <Gamepad2 />
                  </div>
                  <strong>Siap untuk bermain?</strong>
                  <small>Game Java favoritmu, di satu tempat.</small>
                  <span>
                    Mulai petualangan <ArrowRight />
                  </span>
                </div>
              </div>
              <div className="art-badge">
                <span>
                  <Sparkles />
                </span>
                <div>
                  <strong>Lebih sederhana</strong>
                  <small>Semua dalam satu tempat</small>
                </div>
              </div>
            </div>
          </section>
          <section className="landing-services" id="video-panduan">
            <small>VIDEO PANDUAN</small>
            <h2>Lihat cara membeli dan memakai layanan</h2>
            <div className="landing-products">
              {[
                ["VNC & Emulator", "panduan-zetavnc-v1"],
                ["Beli VPS Cloud", "panduan-vps-v1"],
                ["Beli Akun Cloud", "panduan-akun-cloud-v1"],
              ].map(([title, file]) => (
                <article className="product tutorial-card" key={file}>
                  <h3>{title}</h3>
                  <video
                    controls
                    playsInline
                    preload="none"
                    poster={`/tutorial/${file}.jpg`}
                    aria-label={title}
                  >
                    <source src={`/tutorial/${file}.mp4`} type="video/mp4" />
                    <track
                      kind="captions"
                      src={`/tutorial/${file}.vtt`}
                      srcLang="id"
                      label="Indonesia"
                      default
                    />
                  </video>
                  <a href={`/tutorial/${file}.mp4`}>Buka video {title}</a>
                </article>
              ))}
            </div>
          </section>
          <div className="landing-chips" aria-label="Layanan ZetaVNC">
            <a href="/j2me">Game Java</a>
            <a href="/j2me">Emulator cloud</a>
            <a href="/vps">VPS Cloud</a>
            <a href="/cloud-accounts">Akun Cloud</a>
            <a href="/status">Status server</a>
          </div>
          <section className="landing-services" id="layanan">
            <small>PILIH LAYANAN</small>
            <h2>Semua yang kamu butuhkan</h2>
            <div className="landing-products">
              {[
                [
                  Gamepad2,
                  "Emulator J2ME",
                  "Game Java di cloud",
                  "Pilih game, unggah JAR, lalu main lewat web atau Viewer.",
                  "/j2me",
                ],
                [
                  Server,
                  "VPS Cloud",
                  "Server virtual",
                  "Pilih paket, lokasi, dan sistem operasi.",
                  "/vps",
                ],
                [
                  Cloud,
                  "Akun Cloud",
                  "Pilihan akun cloud",
                  "Pilih akun cloud dari stok admin dan bayar dengan QRIS, VA, atau saldo.",
                  "/cloud-accounts",
                ],
              ].map(([Icon, title, category, description, href]) => (
                <a className="product" href={href} key={title}>
                  <div className="product-heading">
                    <span className="product-icon">
                      <Icon />
                    </span>
                    <span>
                      <strong>{title}</strong>
                      <small>{category}</small>
                    </span>
                    <ArrowUpRight className="product-arrow" />
                  </div>
                  <p>{description}</p>
                  <span className="product-link">
                    Lihat layanan <span>→</span>
                  </span>
                </a>
              ))}
            </div>
          </section>
          <Status {...props} />
          <section className="landing-about">
            <small>SEMUA DALAM SATU PORTAL</small>
            <h2>Lebih mudah untuk mulai.</h2>
            <div className="landing-steps">
              <div>
                <b>1</b>
                <h3>Pilih layanan</h3>
                <p>Temukan emulator atau server sesuai kebutuhanmu.</p>
              </div>
              <div>
                <b>2</b>
                <h3>Bayar dengan mudah</h3>
                <p>Gunakan saldo atau pembayaran online dari dalam portal.</p>
              </div>
              <div>
                <b>3</b>
                <h3>Siap digunakan</h3>
                <p>Kelola layanan dan hubungi bantuan dari akunmu.</p>
              </div>
            </div>
          </section>
          <h2>Pertanyaan umum</h2>
          <details>
            <summary>Apakah perlu memasang aplikasi?</summary>Emulator bisa
            dimainkan langsung di browser. Untuk VPS, gunakan klien SSH.
          </details>
          <details>
            <summary>Bagaimana kalau VPS gagal dibuat?</summary> Infrastruktur
            berasal dari mitra cloud pihak ketiga. Dana pesanan yang gagal
            dibuat dikembalikan ke saldo ZetaVNC.
          </details>
        </>
      )}
      <footer>
        © ZetaVNC · <a href="/support">Bantuan</a>
      </footer>
    </main>
  );
}
function Shop({ api, run, tell, grant, done }) {
  const [v, , err] = useData(api, "catalog"),
    [b, set] = useState({}),
    [step, next] = useState(0),
    [login, method] = useState("password");
  if (!v) return <p>{err || "Memuat paket…"}</p>;
  const plan = v.plans.find((p) => p.id === b.plan),
    opts = v.options.filter((o) => o.plan === b.plan),
    os = opts.filter((o) => o.region === b.region);
  const pick = (x) => {
    set({ ...b, ...x, requestId: crypto.randomUUID() });
    next(step + 1);
  };
  return (
    <section className="shelf vps-shop">
      <small>
        {
          [
            "1 · Paket",
            "2 · Lokasi",
            "3 · Sistem operasi",
            "4 · Login",
            "5 · Konfirmasi",
          ][step]
        }
      </small>
      {plan && (
        <div className="summaryBox">
          {plan.name} · {b.location} {b.os} ·{" "}
          {grant ? "Gratis" : money(plan.price) + " / " + period[plan.unit]}{" "}
          <button
            onClick={() => {
              set({});
              next(0);
            }}
          >
            Ubah
          </button>
        </div>
      )}
      {step === 0 && (
        <div className="tiles">
          {!v.plans.length && !v.pendingSizes?.length && (
            <article>
              <Cloud />
              <h3>Belum ada paket aktif</h3>Harga dan kapasitas sedang
              disiapkan.
            </article>
          )}
          {v.pendingSizes?.map((s, i) => (
            <article key={i}>
              <Cloud />
              <h3>Paket sedang disiapkan</h3>
              <p>Harga dan durasi belum ditetapkan</p>
              <button disabled>Belum tersedia untuk dibeli</button>
            </article>
          ))}
          {v.plans.map((p) => {
            const o = v.options.find((x) => x.plan === p.id);
            return (
              <article key={p.id}>
                <Cloud />
                <h3>{p.name}</h3>
                <p>
                  {money(p.price)} / {period[p.unit]} ·{" "}
                  {o ? "Tersedia" : "Belum tersedia"}
                </p>
                <button
                  disabled={!o}
                  onClick={() => pick({ plan: p.id, price: p.price })}
                >
                  {o ? "Pilih paket" : "Stok habis"}
                </button>
              </article>
            );
          })}
        </div>
      )}
      {step === 1 &&
        opts
          .filter((o, i) => opts.findIndex((k) => k.region === o.region) === i)
          .map((o) => (
            <button
              className="option-card"
              type="button"
              key={o.region}
              onClick={() => pick({ region: o.region, location: o.location })}
            >
              <span className="region-icon">
                <MapPin />
              </span>
              <span>
                <strong>{o.location}</strong>
                <small>Tersedia</small>
              </span>
              <ArrowRight />
            </button>
          ))}
      {step === 2 &&
        os.map((o, i) => (
          <button key={i} onClick={() => pick({ image: o.image, os: o.os })}>
            {o.os}
          </button>
        ))}
      {step === 3 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            pick({
              key: e.currentTarget.elements.ssh?.value
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .join(" "),
            });
          }}
        >
          <select
            aria-label="Login"
            value={login}
            onChange={(e) => method(e.target.value)}
          >
            <option value="password">Kata sandi acak</option>
            <option value="key">Hanya kunci SSH</option>
          </select>
          {login === "key" && (
            <textarea
              name="ssh"
              required
              placeholder="ssh-ed25519 … (kunci publik)"
            />
          )}
          <button>Lanjut</button>
        </form>
      )}
      {step === 4 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = Object.fromEntries(new FormData(e.currentTarget));
            run(async () => {
              const r = await api(grant ? "cloud/grant" : "wallet/buy", {
                ...b,
                ...f,
                terms: true,
                kind: "vps",
                days: f.days || null,
              });
              if (grant) {
                set({});
                next(0);
                await done();
                tell("VPS masuk antrean");
              } else location.assign(r.invoice ? "/payments" : "/my-vps");
            });
          }}
        >
          {grant ? (
            <>
              <select required name="uid">
                {grant
                  .filter((u) => u.vps_verified)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.email}
                    </option>
                  ))}
              </select>
              <input name="reason" required placeholder="Alasan pemberian" />
              <input
                name="days"
                type="number"
                min="1"
                max="365"
                placeholder="Hari, kosong = tanpa batas"
              />
            </>
          ) : (
            <>
              <PaymentChoice api={api} withWallet price={plan.price} />
              <label>
                <input required type="checkbox" /> Saya menyetujui ketentuan
                berikut.
              </label>
            </>
          )}
          <button className="primary">
            {grant ? "Buat VPS gratis" : "Bayar " + money(plan.price)}
          </button>
        </form>
      )}
      <p id="syarat">{terms}</p>
    </section>
  );
}
const states = {
  pending: "Menunggu pembayaran",
  review: "Menunggu tinjauan",
  missing: "Tidak ditemukan",
  paid: "Dibayar",
  provisioning: "Sedang dibuat",
  active: "Aktif",
  deleted: "Dihapus",
  stopped: "Berhenti",
  suspended: "Ditangguhkan",
  refunded: "Dana dikembalikan",
  cancelled: "Dibatalkan",
  warranty: "Pemeriksaan aktivasi",
  error: "Gangguan",
};
function Renew({ o, send }) {
  const [requestId] = useState(() => crypto.randomUUID());
  return (
    <button
      onClick={() => {
        if (
          confirm(
            "Perpanjang dengan saldo " +
              money(o.current_price) +
              " / " +
              period[o.unit] +
              "?",
          )
        )
          send("vps/renew", {
            id: o.id,
            price: o.current_price,
            unit: o.unit,
            requestId,
          });
      }}
    >
      Perpanjang · {money(o.current_price)} / {period[o.unit]}
    </button>
  );
}
export function Fleet({ admin = false, api, run, tell }) {
  const [pending, ask] = useState();
  const [v, load, err] = useData(api, admin ? "cloud/ops" : "vps", 15000),
    [search, find] = useState(""),
    [access, show] = useState(null);
  useEffect(() => {
    if (!access) return;
    const t = setTimeout(() => show(null), 30000);
    return () => clearTimeout(t);
  }, [access]);
  const ids = admin
    ? ""
    : v
        ?.filter(
          (o) =>
            !o.busy &&
            ["active", "stopped"].includes(o.state) &&
            Date.parse(o.expires) > Date.now(),
        )
        .map((o) => o.id)
        .join(",") || "";
  useEffect(() => {
    if (!ids) return;
    let stopped = false,
      timer,
      delay = 15000,
      i = 0;
    const list = ids.split(",");
    async function poll() {
      if (!document.hidden) {
        try {
          await api("vps/status", { id: list[i++ % list.length] });
          delay = 15000;
          if (!stopped) await load();
        } catch {
          delay = Math.min(delay * 2, 120000);
        }
      }
      if (!stopped) timer = setTimeout(poll, delay);
    }
    timer = setTimeout(poll, 2000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [ids]);
  if (!v) return <p>{err || "Memuat VPS…"}</p>;
  const send = (url, data) =>
    run(async () => {
      await api(url, data);
      await load();
      tell("Permintaan diterima");
    });
  const rows = (admin ? v.orders : v).filter((o) =>
    [admin && o.ip, o.uid, o.id, o.region, o.name]
      .join(" ")
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <section className="shelf">
      <div className="between">
        <h2>{admin ? "Pesanan dan instance" : "VPS Saya"}</h2>
        {!admin && (
          <a href="/vps" className="btn primary">
            Beli VPS
          </a>
        )}
      </div>
      {err}
      <input
        aria-label="Cari VPS"
        placeholder="Cari VPS"
        value={search}
        onChange={(e) => find(e.target.value)}
      />
      {!admin && (
        <details>
          <summary>Tautkan VPS Saya</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = e.currentTarget;
              send("vps/claim", Object.fromEntries(new FormData(f)));
              f.reset();
            }}
          >
            <input name="ip" required placeholder="IP publik" />
            <input
              name="code"
              required
              placeholder="Kode klaim dari admin"
              autoComplete="off"
            />
            <button>Tautkan</button>
          </form>
        </details>
      )}
      {pending && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send("cloud/action", {
              ...pending,
              ...Object.fromEntries(new FormData(e.currentTarget)),
            });
            ask(null);
          }}
        >
          <h3>
            Konfirmasi {pending.action} · {pending.id}
          </h3>
          <input
            type="password"
            name="password"
            required
            placeholder="Kata sandi admin"
          />
          <input name="otp" required placeholder="2FA" />
          <button>Jalankan</button>
          <button type="button" onClick={() => ask(null)}>
            Batal
          </button>
        </form>
      )}
      {!rows.length && <p>Belum ada pesanan yang sesuai.</p>}
      <div className="tiles">
        {rows.map((o) => {
          const id = o.id,
            act = (action, upgrade) => {
              if (o.busy) return;
              const b = { id, action, requestId: crypto.randomUUID() };
              if (upgrade) {
                if (
                  !confirm(
                    "Naikkan ukuran setelah harga disepakati? Biaya infrastruktur naik. Penagihan selisih dilakukan manual.",
                  )
                )
                  return;
                Object.assign(b, {
                  plan: upgrade.plan,
                  price: upgrade.price,
                  confirm: true,
                });
              }
              if (action === "delete") {
                b.confirm = prompt(
                  "Hapus permanen beserta datanya. Ketik " + o.hostname,
                );
                if (b.confirm !== o.hostname) return;
              }
              if (action === "transfer") {
                b.email = prompt("Email pemilik baru");
                if (!b.email) return;
                b.confirm = prompt(
                  "Pastikan data lama dibersihkan dan semua akses OS diganti. Ketik " +
                    o.hostname +
                    " untuk alih pemilik",
                );
                if (b.confirm !== o.hostname) return;
              }
              if (action === "tags") {
                b.tag = prompt("Tag (huruf kecil dan angka, maksimal 24)");
                if (!b.tag) return;
              }
              const warning = {
                stop: "Matikan VPS?",
                hard: "Paksa restart seperti mencabut kabel. Data bisa hilang. Lanjutkan?",
                suspend: "Tangguhkan VPS?",
                recovery:
                  "Restart memakai OS pemulihan untuk memperbaiki disk?",
                normal: "Keluar dari pemulihan dan mulai ulang?",
              }[action];
              if (warning) {
                if (!confirm(warning)) return;
                b.confirm = true;
              }
              show(null);
              if (admin) {
                ask(b);
                window.scrollTo(0, 0);
              } else send("vps/action", b);
            };
          return (
            <article key={id} id={id}>
              <small>
                {states[o.status === "active" ? o.state : o.status] ||
                  "Diproses"}{" "}
                · {o.source === "admin_grant" ? "Gratis" : money(o.price)}
              </small>
              <h3>
                {o.name || "#" + o.uid} · {o.location || o.region}
              </h3>
              <p>
                {o.os}{" "}
                {admin &&
                  o.ip &&
                  `${o.username ? o.username + "@" : ""}${o.ip}`}
                <br />
                {o.hostname}
              </p>
              {o.source === "manual" && (
                <p>VPS tertaut · ditangguhkan setelah tenggang 24 jam.</p>
              )}
              {o.history?.length > 0 && (
                <details>
                  <summary>Aktivitas · {o.history[0].status}</summary>
                  {o.history.map((h, i) => (
                    <p key={i}>
                      {new Date(h.created).toLocaleString("id-ID")} · {h.actor}{" "}
                      · {h.kind} · {h.status} {h.result}
                    </p>
                  ))}
                </details>
              )}
              {o.busy && <p>Sedang diproses…</p>}
              {o.ssh_checked && (
                <p>
                  Pemeriksaan aktivasi:{" "}
                  {o.ssh_reachable == null
                    ? "Belum terkonfirmasi"
                    : o.ssh_reachable
                      ? "Port SSH terjangkau"
                      : "SSH belum terjangkau"}{" "}
                  · {new Date(o.ssh_checked).toLocaleTimeString("id-ID")}
                </p>
              )}
              {o.expires && (
                <p>Hingga {new Date(o.expires).toLocaleString("id-ID")}</p>
              )}
              {o.status === "review" &&
                admin &&
                [true, false].map((approve) => (
                  <button
                    key={String(approve)}
                    onClick={() => send("cloud/review", { id, approve })}
                  >
                    {approve ? "Setujui" : "Tolak"}
                  </button>
                ))}
              {o.status === "pending" && !admin && (
                <a href="/payments">Buka pembayaran</a>
              )}
              {o.status === "active" && !o.busy && (
                <>
                  {!admin && ["active", "stopped"].includes(o.state) && (
                    <>
                      {o.source !== "manual" && (
                        <details>
                          <summary>Firewall</summary>
                          {["ssh", "web", "rdp"].map((a) => (
                            <button
                              key={a}
                              onClick={() => {
                                if (
                                  confirm(
                                    "Terapkan preset baru? Port di luar preset ini akan ditutup.",
                                  )
                                )
                                  act(a);
                              }}
                            >
                              {
                                {
                                  ssh: "SSH saja",
                                  web: "SSH + Web",
                                  rdp: "SSH + RDP",
                                }[a]
                              }
                            </button>
                          ))}
                        </details>
                      )}
                      {o.renewable &&
                        Date.parse(o.expires) > Date.now() &&
                        Date.parse(o.ready) < Date.now() - 600000 && (
                          <Renew key={o.expires} o={o} send={send} />
                        )}
                    </>
                  )}
                  {!admin &&
                    o.has_password &&
                    o.state !== "suspended" &&
                    (access?.id === id ? (
                      <div>
                        <code>{access.password}</code>
                        <p>Ganti setelah login pertama.</p>
                        <button onClick={() => show(null)}>Tutup</button>
                      </div>
                    ) : (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = e.currentTarget,
                            password = f.elements.password?.value;
                          f.reset();
                          run(async () => {
                            const result = await api("vps/password", {
                              id,
                              password,
                            });
                            show({ id, password: result.password });
                            await load();
                          });
                        }}
                      >
                        {o.revealed && (
                          <input
                            type="password"
                            autoComplete="off"
                            name="password"
                            required
                            placeholder="Kata sandi akun ZetaVNC"
                          />
                        )}
                        <button>Lihat kata sandi awal</button>
                      </form>
                    ))}
                  {(admin
                    ? ["suspend"]
                    : o.state === "active"
                      ? ["stop", "reboot"]
                      : o.state === "stopped"
                        ? ["start"]
                        : []
                  ).map((a) => (
                    <button key={a} onClick={() => act(a)}>
                      {
                        {
                          suspend: "Tangguhkan",
                          stop: "Matikan",
                          start: "Nyalakan",
                          reboot: "Mulai ulang",
                        }[a]
                      }
                    </button>
                  ))}
                  {!admin && o.source !== "manual" && o.state === "active" && (
                    <button onClick={() => send("vps/report", { id })}>
                      Lapor tidak bisa login
                    </button>
                  )}
                  {o.state === "active" && (
                    <>
                      {admin && (
                        <>
                          <button onClick={() => act("reboot")}>Restart</button>
                          <button onClick={() => act("stop")}>Matikan</button>
                        </>
                      )}
                      <button
                        onClick={() => act(o.recovery ? "normal" : "recovery")}
                      >
                        {o.recovery
                          ? "Keluar dari pemulihan"
                          : "Mode Pemulihan"}
                      </button>
                      <button onClick={() => act("tags")}>Atur tag</button>
                      <button
                        onClick={() => {
                          if (
                            confirm("Gunakan nama host ZetaVNC sebagai rDNS?")
                          )
                            act("rdns");
                        }}
                      >
                        Atur rDNS
                      </button>
                      {admin &&
                        o.upgrades
                          ?.filter(
                            (x) => o.source !== "manual" || x.unit === "month",
                          )
                          .map((x) => (
                            <button
                              key={x.plan}
                              onClick={() => act("resize", x)}
                            >
                              Naik ke {x.name} · {money(x.price)} /{" "}
                              {period[x.unit]}
                            </button>
                          ))}
                      {!admin && (
                        <a className="btn" href="/support">
                          Minta naik ukuran
                        </a>
                      )}
                      {(admin ||
                        o.history?.find((h) => h.kind === "reboot")?.status ===
                          "gagal") && (
                        <button onClick={() => act("hard")}>
                          Paksa restart
                        </button>
                      )}
                    </>
                  )}
                  {admin && o.source === "manual" && (
                    <button onClick={() => act("transfer")}>
                      Alih pemilik
                    </button>
                  )}
                  {admin && o.state === "stopped" && (
                    <button onClick={() => act("start")}>Nyalakan</button>
                  )}
                  {(admin || o.source !== "manual") && (
                    <button onClick={() => act("delete")}>Hapus</button>
                  )}
                </>
              )}
            </article>
          );
        })}
      </div>
      {admin && (
        <>
          <details>
            <summary>Verifikasi kontak pelanggan</summary>
            {v.users.map((u) => (
              <button
                key={u.id}
                onClick={() => {
                  const reason = prompt(
                    "Catat metode verifikasi atau alasan pencabutan",
                  );
                  if (reason)
                    send("cloud/verify", {
                      id: u.id,
                      verified: !u.vps_verified,
                      reason,
                    });
                }}
              >
                {u.email} · {u.vps_verified ? "Cabut" : "Verifikasi"}
              </button>
            ))}
          </details>
          <details>
            <summary>Buat VPS gratis</summary>
            <Shop {...{ api, run, tell, grant: v.users, done: load }} />
          </details>
          <details>
            <summary>
              Anomali ({v.orphans.length}) & laporan ({v.reports.length})
            </summary>
            {v.orphans.map((x) => (
              <p key={x.remote_id}>
                {x.region} · {x.tag} · {x.remote_id}
              </p>
            ))}
            {v.reports.map((r) => (
              <p key={r.id}>
                {r.order_id} · {r.report}{" "}
                {r.status === "open" && (
                  <button
                    onClick={() => {
                      const message = prompt("Balasan pelanggan");
                      if (message) send("cloud/resolve", { id: r.id, message });
                    }}
                  >
                    Balas & tutup
                  </button>
                )}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
