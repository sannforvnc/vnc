import React, { useState, useEffect } from "react";
import { Cloud, Activity, ArrowUpRight, MapPin } from "lucide-react";
import "./products.css";
const money = (n) => "Rp" + n.toLocaleString("id-ID"),
  period = { day: "hari", week: "minggu", month: "30 hari" };
const terms =
  "Garansi aktivasi 10 menit sejak siap. Laporkan kendala login dari VPS Saya. Jika penyediaan gagal, dana kembali ke saldo. Setelah 10 menit berlaku SLA provider. Dilarang mining, DDoS, pemindaian, spam, phishing dan konten ilegal. Pelanggaran dapat menyebabkan penangguhan. Cadangkan data sebelum masa sewa berakhir; server dihapus setelah tenggang 24 jam.";
function Art({ game = false }) {
  return (
    <svg
      className="productArt"
      viewBox="0 0 300 160"
      width="300"
      height="160"
      role="img"
      aria-label={
        game
          ? "Konsol genggam dengan layar permainan"
          : "Tiga lapis server cloud"
      }
    >
      <g fill="none" stroke="currentColor" opacity=".25">
        {[46, 64, 83, 104, 126].map((r) => (
          <ellipse key={r} cx="150" cy="86" rx={r} ry={r * 0.49} />
        ))}
      </g>
      <g stroke="#bfeaff" strokeWidth="2" strokeLinejoin="round">
        {game ? (
          <g transform="rotate(-12 150 80)">
            <rect
              x="70"
              y="38"
              width="160"
              height="93"
              rx="28"
              fill="#385aca"
            />
            <rect
              x="70"
              y="30"
              width="160"
              height="93"
              rx="28"
              fill="#8aacff"
            />
            <rect
              x="111"
              y="41"
              width="78"
              height="70"
              rx="10"
              fill="#122450"
            />
            <path
              fill="#44dfcd"
              stroke="none"
              d="M122 94V82h10V70h11v12h13V62h10v12h12v20z"
            />
            <path stroke="#192e63" strokeWidth="7" d="M80 76h22m-11-11v22" />
            <circle fill="#2153aa" cx="202" cy="82" r="6" />
            <circle fill="#2153aa" cx="215" cy="70" r="6" />
          </g>
        ) : (
          [66, 40, 14].map((y, i) => (
            <g key={y} transform={`translate(150 ${y})`}>
              <path fill="#164278" d="M-74 28v18L0 76l74-30V28" />
              <path
                fill={["#4275d6", "#5996ef", "#74dedc"][i]}
                d="M0 0l74 28L0 58l-74-30z"
              />
              <path d="M12 61l30-12" />
              <circle cx="58" cy="43" r="3" fill="#58ffd2" />
            </g>
          ))
        )}
      </g>
    </svg>
  );
}
function useData(api, path, interval) {
  const [v, set] = useState(),
    [err, error] = useState("");
  async function load() {
    try {
      set(await api(path));
      error("");
    } catch (e) {
      error(e.message);
    }
  }
  useEffect(() => {
    load();
    if (interval) {
      const t = setInterval(load, interval);
      return () => clearInterval(t);
    }
  }, [path]);
  return [v, load, err];
}
const gb = (n) => (n == null ? "—" : (n / 1073741824).toFixed(1));
function Status({ api, full, run, tell }) {
  const [v, , err] = useData(api, "status", 30000),
    [ms, set] = useState();
  async function ping() {
    const t = performance.now();
    await api("ping");
    set(Math.round(performance.now() - t));
  }
  return (
    <section className="shelf">
      <div className="between">
        <h2>Status server</h2>
        {full ? (
          <button onClick={() => run(ping)}>
            Uji latensi {ms != null && `· ${ms} ms ke portal`}
          </button>
        ) : (
          <a href="/status">Semua region →</a>
        )}
      </div>
      {err ||
        (!v ? (
          "Memuat…"
        ) : (
          <div className="tiles">
            {v.regions.slice(0, full ? undefined : 3).map((r, i) => (
              <article key={r.id}>
                <small>
                  <Activity /> {r.status}{" "}
                  {i === 0 && r.score >= 0 ? "· Direkomendasikan" : ""}
                </small>
                <h3>{r.name}</h3>
                <progress max={r.max} value={r.used} />
                <p>
                  {r.used} / {r.max} slot emulator terpakai
                </p>
                {full && (
                  <>
                    <p>
                      RAM {gb(r.ramUsed)} / {gb(r.ram)} GB
                      <br />
                      Disk {gb(r.diskUsed)} / {gb(r.disk)} GB
                      <br />
                      {r.cpu ?? "—"} CPU · Beban {r.load ?? "—"}
                      <br />
                      Gerbang → region {r.lag ?? "—"} ms
                      <br />
                      Online dalam sampel 30 hari:{" "}
                      {r.uptime == null ? "—" : r.uptime + "%"}
                    </p>
                    {r.score < 0 && (
                      <button
                        onClick={() =>
                          run(async () => {
                            await api("waitlist", { region: r.id });
                            tell("Kami akan memberi tahu saat tersedia.");
                          })
                        }
                      >
                        Kabari saat tersedia
                      </button>
                    )}
                  </>
                )}
              </article>
            ))}
            {full &&
              v.cloud.map((c, i) => (
                <article key={i}>
                  <Cloud /> VPS · {c.name}
                  <p>{c.available ? "Tersedia" : "Penuh"}</p>
                </article>
              ))}
          </div>
        ))}
      {full && (
        <>
          <h3>Insiden & perawatan</h3>
          {v?.updates.length
            ? v.updates.map((u) => (
                <p key={u.created}>
                  {new Date(u.created).toLocaleString("id-ID")} · {u.message}
                </p>
              ))
            : "Belum ada pengumuman."}
        </>
      )}
    </section>
  );
}
export function Catalog({ path, Logo, ...props }) {
  return (
    <main className="store">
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
            Server virtual dengan IP publik dan akses SSH. Pilih lokasi dan
            sistem operasi, lalu bayar dengan QRIS atau saldo. Verifikasi kontak
            melalui Bantuan sebelum memesan.
          </p>
          <a className="btn" href="/my-vps">
            VPS Saya →
          </a>
          <Shop {...props} />
          <details>
            <summary>Bagaimana cara mengakses server?</summary>Setelah aktif,
            buka VPS Saya untuk melihat IP, pengguna dan akses awal. Gunakan
            klien SSH dan segera ganti kata sandi.
          </details>
        </>
      ) : (
        <>
          <section className="intro">
            <small>ZetaVNC &nbsp; / &nbsp; Katalog layanan</small>
            <h1>
              Satu portal untuk
              <br />
              game dan server.
            </h1>
            <p>
              Mainkan game Java di browser atau kelola server virtualmu sendiri.
            </p>
          </section>
          <div className="tiles duo">
            {[true, false].map((g) => (
              <a
                className="product"
                key={String(g)}
                href={g ? "/j2me" : "/vps"}
              >
                <Art game={g} />
                <h2>
                  {g ? "Emulator J2ME" : "VPS Cloud"} <ArrowUpRight />
                </h2>
                <p>
                  {g
                    ? "Pilih game, unggah JAR, lalu main lewat web atau Viewer."
                    : "Pilih RAM, lokasi, dan OS. Akses server lewat SSH."}
                </p>
              </a>
            ))}
          </div>
          <a className="product" href="/cloud-accounts">
            <Cloud />
            <h2>
              Akun Cloud <ArrowUpRight />
            </h2>
            <p>
              Pilih akun cloud dari stok admin dan bayar melalui QRIS atau
              saldo.
            </p>
          </a>
          <Status {...props} />
          <h2>Mengapa ZetaVNC?</h2>
          <p>
            Satu saldo untuk kedua produk, kapasitas region terlihat sebelum
            memesan, dan bantuan dari dalam portal.
          </p>
          <details>
            <summary>Apakah perlu memasang aplikasi?</summary>Emulator bisa
            dimainkan langsung di browser. Untuk VPS, gunakan klien SSH.
          </details>
          <details>
            <summary>Bagaimana kalau VPS gagal dibuat?</summary>Dana pesanan
            yang gagal dibuat dikembalikan ke saldo ZetaVNC.
          </details>
        </>
      )}
      <footer>© ZetaVNC · support@zeetasi.my.id</footer>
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
    <section className="shelf">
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
              <h3>
                {s.ram_mb / 1024} GB · {s.vcpu} vCPU
              </h3>
              <p>{s.disk_gb} GB disk · Harga dan durasi belum ditetapkan</p>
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
                  {o ? o.disk_gb + " GB disk" : "Belum tersedia"}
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
              key={o.region}
              onClick={() => pick({ region: o.region, location: o.location })}
            >
              <MapPin />
              {o.location}
            </button>
          ))}
      {step === 2 &&
        os.map((o, i) => (
          <button key={i} onClick={() => pick({ image: o.image, os: o.os })}>
            {o.os} · {o.disk_gb} GB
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
              <select name="payment" aria-label="Pembayaran">
                <option value="wallet">Saldo</option>
                <option value="qris">QRIS</option>
              </select>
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
      <p>{terms}</p>
    </section>
  );
}
const states = {
  pending: "Menunggu pembayaran",
  review: "Menunggu tinjauan",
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
  const [v, load, err] = useData(api, admin ? "cloud/ops" : "vps", 15000),
    [search, find] = useState(""),
    [access, show] = useState(null);
  useEffect(() => {
    if (!access) return;
    const t = setTimeout(() => show(null), 30000);
    return () => clearTimeout(t);
  }, [access]);
  if (!v) return <p>{err || "Memuat VPS…"}</p>;
  const send = (url, data) =>
    run(async () => {
      await api(url, data);
      await load();
      tell("Permintaan diterima");
    });
  const rows = (admin ? v.orders : v).filter((o) =>
    [o.ip, o.uid, o.id, o.region, o.name]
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
      {!rows.length && <p>Belum ada pesanan yang sesuai.</p>}
      <div className="tiles">
        {rows.map((o) => {
          const id = o.id,
            act = (action) => {
              if (
                action === "delete" &&
                (!confirm("Hapus permanen termasuk seluruh data server?") ||
                  prompt("Ketik HAPUS untuk konfirmasi") !== "HAPUS")
              )
                return;
              show(null);
              send(admin ? "cloud/action" : "vps/action", {
                id,
                action,
                confirm: id,
              });
            };
          return (
            <article key={id}>
              <small>
                {states[o.status === "active" ? o.state : o.status] ||
                  "Diproses"}{" "}
                · {o.source === "admin_grant" ? "Gratis" : money(o.price)}
              </small>
              <h3>
                {o.name || "#" + o.uid} · {o.location || o.region}
              </h3>
              <p>
                {o.os} {o.ip && `${o.username ? o.username + "@" : ""}${o.ip}`}
                <br />
                {id}
              </p>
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
              {o.status === "active" && (
                <>
                  {!admin && ["active", "stopped"].includes(o.state) && (
                    <>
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
                  {!admin && o.state === "active" && (
                    <button onClick={() => send("vps/report", { id })}>
                      Lapor tidak bisa login
                    </button>
                  )}
                  <button onClick={() => act("delete")}>Hapus</button>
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
