import { PaymentChoice, Instrument, PaymentEvents } from "./Payments";
import { AccountCatalog, AccountOrders, AccountAdmin } from "./AccountSales";
import {
  CustomerLogin,
  Account,
  Verify,
  MailAdmin,
  Announcement,
} from "./Email";
import { Factors } from "./Factors";
import { challenge } from "./challenge";
import { Catalog, Fleet } from "./Products";
import { HomeGrid, QuickFind } from "./HomeGrid";

import { GhostBanner } from "./Safety";
import Appearance from "./Appearance";
import { Presets, Options, normal } from "./Afk";
import RegionSetup from "./RegionSetup.jsx";
import React, { useState, useEffect, lazy, Suspense } from "react";
import {
  ArrowRight,
  Gamepad2,
  Layers,
  ShieldCheck,
  MonitorSmartphone,
  Cloud,
  Menu,
  ChevronDown,
  Zap,
  LogOut,
  Bell,
  LayoutDashboard,
  Library,
  Wallet,
  Settings,
  LifeBuoy,
  Users,
  Activity,
  History,
  Ticket,
  FileBox,
  Server,
  Receipt,
  Play,
  Heart,
  RotateCcw,
  Square,
  Terminal,
  Trash2,
  Star,
  UploadCloud,
} from "lucide-react";
import "@fontsource-variable/plus-jakarta-sans";
import "./style.css";
import "./landing.css";
import "./portal.css";
import "./home.css";
import "./redesign.css";
import ViewerHelp from "./ViewerHelp";
import SessionBuilder, { ProfileField, RegionField } from "./SessionBuilder";
const Player = lazy(() => import("./Player"));
const path = location.pathname.slice(1),
  go = (p) => location.assign("/" + p),
  money = (n) => {
    const value = /^-?\d+$/.test(String(n)) ? BigInt(n) : Number(n);
    return "Rp" + value.toLocaleString("id-ID");
  },
  date = (d) => (d ? new Date(d).toLocaleString("id-ID") : "—"),
  form = (e) => Object.fromEntries(new FormData(e.currentTarget));
export async function api(route, body) {
  if (body) body = await challenge(route, body);
  const file = body instanceof FormData;
  const r = await fetch(
    "/api/" + route,
    body
      ? {
          method: "POST",
          headers: file ? {} : { "Content-Type": "application/json" },
          body: file ? body : JSON.stringify(body),
        }
      : {},
  );
  const data = await r.json().catch(() => ({ error: "Coba lagi nanti" }));
  if (!r.ok)
    throw Object.assign(Error(data.error), {
      status: r.status,
      needsVerification: data.needsVerification,
    });
  return data;
}
function Logo() {
  return (
    <a href="/" className="logo">
      <svg width="39" height="36" viewBox="0 0 42 38" fill="none">
        <path fill="#3784ff" d="M9 2h32l-7 9H3zM8 27h31l-7 9H1z" />
        <path fill="#66ceff" d="M23 10h11L18 28H7z" />
      </svg>
      Zeta<span>VNC</span>
    </a>
  );
}
function Gem({ i }) {
  const color = ["#4be1bd", "#49b3ff", "#ab74ff", "#ffba40", "#f879ae"][i % 5];
  return (
    <svg
      width="47"
      height="45"
      viewBox="0 0 42 40"
      style={{ color, filter: "drop-shadow(0 3px 11px " + color + "50)" }}
      shapeRendering="crispEdges"
    >
      <path
        d="M11 6h20v3h4v4h3v7h-3v3h-3v3h-3v3h-3v3h-3v3h-5v-3h-3v-3h-3v-3H9v-3H6v-3H3v-7h4V9h4Z"
        fill="currentColor"
      />
      <path d="M4 17h33l-16 17z" fill="#161257" opacity=".35" />
      <path d="M13 17l8-11 8 11-8 16Z" fill="currentColor" />
      <path
        d="M7 14h4v-4h5V7h5v4h-4v4h-4v3H7zM31 2h2v7h-2zM29 4h6v2h-6z"
        fill="white"
      />
      <path
        d="M4 17h33M21 18v14"
        stroke="white"
        opacity=".42"
        strokeWidth="2"
      />
    </svg>
  );
}
function Plans({
  plans,
  buy,
  label = "Pilih Paket",
  extra,
  title = "Pilih durasi bermainmu",
  sectionId = "paket",
}) {
  return (
    <section className="wrap plans" id={sectionId}>
      <div className="eyebrow">PAKET SEWA</div>
      <h2>{title}</h2>
      <div className="gridPlans">
        {plans?.map((p, i) => (
          <article
            key={p.id}
            className={"plan " + (p.days === 7 ? "featured" : "")}
          >
            {p.days === 7 && (
              <small className="tag">
                <Star size={13} fill="currentColor" />
                Pilihan
              </small>
            )}
            <Gem i={i} />
            <h3>{p.days} Hari</h3>
            <strong>{money(p.price)}</strong>
            <p>{p.slots} slot sesi bersamaan</p>
            <button
              className={p.days === 7 ? "primary" : ""}
              onClick={() => buy(p)}
            >
              {label} <ArrowRight />
            </button>
            {extra?.(p)}
          </article>
        ))}
        {plans?.length === 0 && "Belum ada paket tersedia."}
      </div>
    </section>
  );
}
function Home({ plans }) {
  const [open, set] = useState(false);
  return (
    <div className="landing landing-j2me">
      <header>
        <div className="wrap nav">
          <Logo />
          <nav className={open ? "expanded" : ""} onClick={() => set(false)}>
            <a className="active" href="#">
              Beranda
            </a>
            <a href="#fitur">Fitur</a>
            <a href="#paket">Paket</a>
            <a href="#faq">FAQ</a>
          </nav>
          <div className="row">
            <a href="/login" className="login">
              Masuk
            </a>
            <a href="/register" className="primary btn">
              Daftar Gratis <ArrowRight />
            </a>
            <button
              className="mobile"
              aria-label="Menu"
              onClick={() => set(!open)}
            >
              <Menu />
            </button>
          </div>
        </div>
      </header>
      <main className="hero">
        <div aria-hidden="true" className="hero-device">
          <Gamepad2 />
        </div>
        <div className="wrap">
          <div className="pill">
            <i />
            Cloud Emulator J2ME
          </div>
          <h1>
            Main Game Java
            <br />
            <span>Tanpa Batas.</span>
          </h1>
          <p>
            Hidupkan kembali game Java favoritmu di cloud. Akses dari browser
            atau aplikasi VNC, kapan saja dan di mana saja.
          </p>
          <div className="row">
            <a href="/register" className="primary btn">
              <Gamepad2 />
              Mulai Bermain
            </a>
            <a href="#paket" className="btn">
              <Layers />
              Lihat Paket
            </a>
          </div>
          <div className="benefits">
            <span>
              <Zap />
              Kontrol Sentuh
            </span>
            <span>
              <ShieldCheck />
              Akses Aman
            </span>
            <span>
              <MonitorSmartphone />
              Multi-Device
            </span>
          </div>
        </div>
      </main>
      <Plans plans={plans} buy={(p) => go("register?paket=" + p.id)} />
      <section className="wrap section" id="fitur">
        <div className="eyebrow">FITUR</div>
        <h2>Dari ponsel klasik ke cloud</h2>
        <div className="tiles">
          {[
            [
              Cloud,
              "Emulator di cloud",
              "Jalankan game J2ME di server dengan profil layar klasik.",
            ],
            [
              FileBox,
              "Koleksi pribadi",
              "Unggah file JAR dan pasangkan JAD milikmu.",
            ],
            [
              Gamepad2,
              "Kontrol sentuh",
              "Simpan susunan tombol berbeda untuk tiap game.",
            ],
          ].map(([I, n, p]) => (
            <article key={n}>
              <I />
              <h3>{n}</h3>
              <p>{p}</p>
            </article>
          ))}
        </div>
      </section>
      <section id="faq" className="wrap section">
        <h2>Pertanyaan umum</h2>
        {[
          [
            "Bagaimana cara mulai bermain?",
            "Daftar, pilih paket aktif, unggah JAR di Koleksi Game, lalu pilih profil dan mulai sesi.",
          ],
          [
            "Apakah saya perlu memasang aplikasi?",
            "Gunakan browser dengan noVNC. Untuk aplikasi VNC eksternal, gunakan terowongan privat yang disediakan operator.",
          ],
          [
            "Apa yang terjadi saat sewa berakhir?",
            "Sesi akan dihentikan. Akun dan file tetap disimpan.",
          ],
          [
            "Bagaimana cara menghubungi dukungan?",
            <a href="https://wa.me/6285762554515">
              WhatsApp 085762554515 · Bantuan di portal
            </a>,
          ],
        ].map(([a, b]) => (
          <details key={a}>
            <summary>
              {a}
              <ChevronDown />
            </summary>
            <p>{b}</p>
          </details>
        ))}
      </section>
      <footer className="wrap">
        <Logo />
        <a href="/tutorial/">Tutorial VNC</a>© ZetaVNC
      </footer>
    </div>
  );
}
function Auth({ admin, run, tell }) {
  const reg = path === "register" && !admin,
    qs = location.search;
  return (
    <main className="auth">
      <article>
        <Logo />
        <p className="auth-kicker">
          {admin ? "PANEL ADMIN" : "PORTAL PELANGGAN"}
        </p>
        {!admin ? (
          <CustomerLogin {...{ api, run, tell, reg, qs }} />
        ) : (
          <>
            <h2>Masuk admin</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const data = form(e);
                run(async () => {
                  await api("login", data);
                  const a = (await api("me")).account;
                  go(
                    a.permissions.includes("*")
                      ? "dashboard"
                      : a.permissions[0] || "dashboard",
                  );
                });
              }}
            >
              <label>
                Email
                <input type="email" name="email" required />
              </label>
              <label>
                Kata sandi
                <input
                  type="password"
                  name="password"
                  minLength="12"
                  required
                />
              </label>
              <input
                name="otp"
                placeholder="Kode 2FA (jika aktif)"
                autoComplete="one-time-code"
              />
              <button className="primary">
                Masuk <ArrowRight />
              </button>
            </form>
          </>
        )}
      </article>
    </main>
  );
}
export function Countdown({ end }) {
  const [t, set] = useState(Date.now());
  useEffect(() => {
    const i = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);
  const deadline = Date.parse(end);
  if (!Number.isFinite(deadline))
    return <span>Waktu kedaluwarsa belum tersedia</span>;
  const s = Math.max(0, Math.floor((deadline - t) / 1000));
  return (
    <>
      {Math.floor(s / 86400)} hari{" "}
      {new Date((s % 86400) * 1000).toISOString().slice(11, 19)}
    </>
  );
}
const routes = {
  dashboard: ["Ringkasan", LayoutDashboard],
  games: ["Koleksi Game", Library],
  emulators: ["Emulator", Gamepad2],
  sessions: ["Riwayat Sesi", History],
  subscription: ["Langganan", Ticket],
  packages: ["Paket", Layers],
  payments: ["Pembayaran", Wallet],
  "payment-events": ["Webhook Fintar", Activity],
  profile: ["Pengaturan", Settings],
  support: ["Bantuan", LifeBuoy],
  notifications: ["Notifikasi", Bell],
  email: ["Email", Bell],
  settings: ["Administrasi", Settings],
  users: ["Pelanggan", Users],
  monitoring: ["Server", Activity],
  "audit-logs": ["Audit", Receipt],
  backups: ["Cadangan", Server],
  cloud: ["VPS Cloud", Cloud],
  "my-vps": ["VPS Saya", Cloud],
  "my-accounts": ["Akun Saya", Cloud],
  "account-sales": ["Jual Akun Cloud", Cloud],
};
export default function App({ admin = false, CloudPanel }) {
  const [plans, setPlans] = useState(),
    [data, set] = useState(),
    [msg, tell] = useState(""),
    [open, toggle] = useState(false),
    [busy, wait] = useState(false);
  const home =
      ["", "vps", "status", "j2me", "cloud-accounts"].includes(path) && !admin,
    auth = path === "login" || path === "register" || (!path && admin);
  async function load() {
    try {
      set(await api("me"));
    } catch (e) {
      if (e.status === 401) {
        if (!admin)
          sessionStorage.setItem(
            "afterLogin",
            location.pathname + location.search + location.hash,
          );
        go("login");
      } else tell(e.message);
    }
  }
  useEffect(() => {
    if (!auth && !admin)
      api("packages")
        .then(setPlans)
        .catch((e) => tell(e.message));
    if (!home && !auth) {
      load();
      let next = 0;
      const activity = () => {
        if (admin || Date.now() < next || document.hidden) return;
        next = Date.now() + 3600000;
        api("activity", {}).catch(() => {
          next = Date.now() + 60000;
        });
      };
      activity();
      window.addEventListener("pointerdown", activity);
      window.addEventListener("keydown", activity);
      const timer = setInterval(load, 20000);
      return () => {
        clearInterval(timer);
        window.removeEventListener("pointerdown", activity);
        window.removeEventListener("keydown", activity);
      };
    }
  }, []);
  async function run(fn) {
    if (busy) return;
    wait(true);
    tell("");
    try {
      await fn();
    } catch (e) {
      tell(e.message);
    } finally {
      wait(false);
    }
  }
  const act = (url, b, next) =>
    run(async () => {
      const r = await api(url, b);
      if (next) next(r);
      else {
        await load();
        tell("Perubahan tersimpan");
      }
    });
  const current =
    {
      history: "payments",
      "jar-manager": "games",
      "jad-manager": "games",
      instances: "emulators",
      servers: "monitoring",
      vnc: "emulators",
      subscriptions: "users",
    }[path] || path;
  const links =
    admin && !data?.account.permissions.includes("*")
      ? data?.account.permissions || []
      : admin
        ? [
            "dashboard",
            "users",
            "games",
            "emulators",
            "packages",
            "payments",
            "payment-events",
            "monitoring",
            "notifications",
            "support",
            "settings",
            "email",
            "audit-logs",
            "backups",
            "cloud",
            "account-sales",
          ]
        : [
            "dashboard",
            "games",
            "emulators",
            "sessions",
            "subscription",
            "packages",
            "payments",
            "profile",
            "support",
            "notifications",
            "my-vps",
            "my-accounts",
          ];
  return (
    <div data-theme={data?.account.theme}>
      {!admin && <Announcement api={api} />}
      {busy && <div className="progress" />}
      {msg && (
        <button role="alert" className="toast" onClick={() => tell("")}>
          {msg} ×
        </button>
      )}
      {home ? (
        path === "cloud-accounts" ? (
          <main className="store landing landing-catalog">
            <div className="storeNav between">
              <Logo />
              <a href="/">Beranda</a>
              <a href="/my-accounts">Akun Saya</a>
              <a href="/login">Masuk</a>
            </div>
            <AccountCatalog {...{ api, run, tell }} />
          </main>
        ) : path === "j2me" ? (
          <Home plans={plans} />
        ) : (
          <Catalog {...{ path, api, run, tell, Logo }} />
        )
      ) : auth ? (
        <Auth admin={admin} run={run} tell={tell} />
      ) : !data ? (
        <div className="loading" role="status">
          {msg ? (
            <button onClick={load}>Coba lagi</button>
          ) : (
            <span className="skeleton">Memuat ZetaVNC…</span>
          )}
        </div>
      ) : admin && data.enroll ? (
        <main className="auth">
          <article>
            <h2>Aktifkan 2FA admin</h2>
            <Factors {...{ api, run, tell }} />
            <button onClick={() => location.reload()}>
              Sudah menyimpan kode · Lanjutkan
            </button>
            <button onClick={() => act("logout", {}, () => go("login"))}>
              Keluar
            </button>
          </article>
        </main>
      ) : (
        <div className="shell" data-accent={data.account.home_layout?.accent}>
          <aside className={open ? "show" : ""} id="portal-navigation">
            <Logo />
            <p className="side-label">
              {admin ? "PANEL ADMIN" : "MENU PELANGGAN"}
            </p>
            {links.map((k) => {
              const [label, I] = routes[k];
              return (
                <a
                  key={k}
                  href={"/" + k}
                  className={current === k ? "chosen" : ""}
                >
                  <I />
                  {label}
                </a>
              );
            })}
            <button onClick={() => act("logout", {}, () => go("login"))}>
              <LogOut />
              Keluar
            </button>
          </aside>
          <main className="page">
            <div className="bar">
              <button
                className="mobile"
                aria-label={open ? "Tutup menu" : "Buka menu"}
                aria-expanded={open}
                aria-controls="portal-navigation"
                onClick={() => toggle(!open)}
              >
                <Menu />
              </button>
              <h2>{routes[current]?.[0] || "ZetaVNC"}</h2>
              <QuickFind {...{ links, routes, data, admin, api }} />{" "}
              <a href="/notifications" aria-label="Notifikasi">
                <Bell />
                {data.notes?.filter((n) => !n.seen).length || ""}
              </a>
            </div>
            {!admin && !data.account.email_verified_at && (
              <Verify {...{ api, run, tell }} account={data.account} />
            )}
            {!admin && current === "support" && (
              <a className="btn" href="/tutorial/">
                Tonton tutorial VNC
              </a>
            )}
            {current === (admin ? "settings" : "profile") && (
              <>
                <Appearance />
                {!admin && (
                  <Account {...{ api, run, tell }} account={data.account} />
                )}
                <Factors {...{ api, run, tell }} />
              </>
            )}
            <Content
              {...{
                data,
                admin,
                act,
                plans,
                run,
                current,
                tell,
                load,
                busy,
                CloudPanel,
              }}
            />
          </main>
          {!admin && (
            <nav className="dock" aria-label="Menu cepat">
              {["dashboard", "games", "payments", "profile"].map((k) => {
                const [label, Icon] = routes[k];
                return (
                  <a
                    key={k}
                    aria-current={k === current ? "page" : undefined}
                    href={"/" + k}
                  >
                    <Icon />
                    {
                      {
                        dashboard: "Beranda",
                        games: "Katalog",
                        payments: "Saldo",
                        profile: "Akun",
                      }[k]
                    }
                  </a>
                );
              })}
            </nav>
          )}
        </div>
      )}
    </div>
  );
}
function List({ items, children }) {
  return items?.length ? (
    items.map((item, i) => (
      <article key={item.id || i}>{children(item)}</article>
    ))
  ) : (
    <p className="empty">Belum ada data.</p>
  );
}
function Content({
  CloudPanel,
  data: d,
  admin,
  act,
  plans,
  run,
  current: k,
  tell,
  load,
  busy,
}) {
  const [afk, setAfk] = useState(normal);
  const [search, filter] = useState(""),
    [category, choose] = useState(""),
    [fav, star] = useState(false),
    [player, play] = useState(),
    [log, write] = useState(""),
    [progress, percent] = useState(0);
  const {
    account: a,
    sub: s,
    runs = [],
    games = [],
    invoices = [],
    tickets = [],
    notes = [],
  } = d;
  const balance = d.wallet?.balance ?? "0";
  const active = runs.filter((r) => !r.ended),
    submit = (fn) => (e) => {
      e.preventDefault();
      fn(form(e), e.currentTarget);
    };
  const allowed =
    !admin || a.permissions.includes("*") || a.permissions.includes(k);
  const stats = admin
    ? [
        ["Pelanggan", d.users?.length],
        [
          "Aktif",
          d.users?.filter(
            (u) => Date.parse(u.expires) > Date.now() && !u.suspended,
          ).length,
        ],
        ["Pendapatan", money(d.revenue)],
        ["Sesi aktif", active.length],
      ]
    : [
        ["Saldo", money(balance)],
        ["Paket", s?.name || "Belum aktif"],
        ["Sisa waktu", s ? <Countdown end={s.expires} /> : "—"],
        ["Sesi aktif", (s?.used ?? 0) + " / " + (s?.quota || 0)],
      ];
  if (admin && k === "email" && a.permissions.includes("*"))
    return <MailAdmin {...{ api, run, tell }} />;
  if (!allowed) return <p>Hak akses tidak tersedia.</p>;
  if (!admin && k === "my-accounts")
    return <AccountOrders {...{ api, run, tell }} />;
  if (admin && k === "account-sales")
    return <AccountAdmin {...{ api, run, tell }} />;
  if (!admin && k === "my-vps") return <Fleet {...{ api, run, tell }} />;
  if (admin && k === "cloud") return <CloudPanel {...{ api, run, tell }} />;
  if (player)
    return (
      <Suspense fallback="Menghubungkan…">
        <Player
          key={player.id}
          sessions={runs.filter(
            (r) =>
              (!admin || r.admin_owner === a.id) &&
              (!r.ended || r.state === "Error"),
          )}
          switchTo={play}
          soon={s && Date.parse(s.expires) - Date.now() < 86400000}
          {...{ player, api, tell }}
          globalPresets={d.presets || []}
          initial={d.configs?.find((c) => c.game === player.game)?.config}
          persistControls={!admin}
          stopSession={() =>
            run(async () => {
              await api(admin ? "stop" : "session", {
                id: player.id,
                action: "stop",
              });
              play(null);
              await load();
            })
          }
          close={() => play(null)}
        />
      </Suspense>
    );
  function sessions(items) {
    return (
      <List items={items}>
        {(r) => (
          <>
            <div className="between">
              <h3>{r.name}</h3>
              <small className="state" data-state={r.state}>
                {r.state}
              </small>
            </div>
            <p>
              {r.profile} · {r.region_name || "Server utama"} ·{" "}
              {date(r.started)}{" "}
              {admin &&
                r.usage &&
                !r.ended &&
                ` · CPU ${r.usage.cpu} · RAM ${r.usage.ram}`}{" "}
              {admin &&
                (r.admin_owner ? " · Pribadi admin" : " · Pelanggan #" + r.uid)}
              {r.created_by_admin && " · Sesi gratis dari admin"}
            </p>
            {!!(
              r.activity?.revives ||
              r.activity?.relogs ||
              r.activity?.restartCount
            ) && (
              <p>
                AFK · Revive {r.activity.revives || 0} · Relog{" "}
                {r.activity.relogs || 0} · Restart{" "}
                {r.activity.restartCount || 0}
              </p>
            )}
            {(!admin || r.admin_owner === a.id) && r.state === "Online" && (
              <GhostBanner
                state={r.activity}
                api={api}
                tell={tell}
                id={r.id}
                open={() =>
                  act("access", { id: r.id }, (info) =>
                    play({
                      ...r,
                      ...info,
                      accountKey: (admin ? "admin" : "user") + a.id,
                    }),
                  )
                }
              />
            )}
            {r.activity?.reason && <p>Perlu perhatian: {r.activity.reason}</p>}
            {r.diagnosis && <p role="status">{r.diagnosis}</p>}
            {(!admin || r.admin_owner === a.id) && r.state === "Online" && (
              <section className="play-options" aria-label="Pilih cara bermain">
                <h4>Pilih cara bermain</h4>
                {!admin && (
                  <a className="btn" href={"/play/" + r.id}>
                    Mode Ringan
                  </a>
                )}
                <button
                  className="primary"
                  onClick={() =>
                    act("access", { id: r.id }, (info) =>
                      play({
                        ...r,
                        ...info,
                        accountKey: (admin ? "admin" : "user") + a.id,
                      }),
                    )
                  }
                >
                  <Play /> Main di Web
                  {localStorage.getItem(
                    "lastSession:" + (admin ? "admin" : "user") + a.id,
                  ) === r.id
                    ? " · Terakhir"
                    : ""}
                </button>
                <p>
                  Langsung di browser dengan gamepad virtual. Tanpa VPN atau
                  aplikasi tambahan.
                </p>
                {!admin && (
                  <ViewerHelp
                    api={api}
                    key={r.started}
                    sessionId={r.id}
                    notify={tell}
                    requestAccess={(id) => api("access", { id })}
                  />
                )}
              </section>
            )}
            <div className="row">
              {r.state !== "Starting" && (
                <button
                  onClick={() =>
                    act(admin ? "instances/restart" : "session", {
                      id: r.id,
                      action: "restart",
                    })
                  }
                >
                  <RotateCcw />
                  Mulai ulang
                </button>
              )}
              {!admin && r.state === "Error" && r.ended && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    const profile = new FormData(event.currentTarget).get(
                      "profile",
                    );
                    run(async () => {
                      try {
                        await api("session", {
                          id: r.id,
                          action: "restart",
                          profile,
                        });
                        tell("Sesi siap.");
                      } finally {
                        await load();
                      }
                    });
                  }}
                >
                  <ProfileField profiles={d.profiles} initial={r.profile} />
                  <button disabled={busy}>Coba profil ini</button>
                </form>
              )}
              {!admin && r.ended && (
                <>
                  <button
                    onClick={() => act("save", { id: r.id, restore: false })}
                  >
                    Cadangkan RMS
                  </button>
                  {r.backup && (
                    <button
                      onClick={() =>
                        confirm("Timpa data dari " + date(r.backup) + "?") &&
                        act("save", { id: r.id, restore: true })
                      }
                    >
                      Pulihkan RMS
                    </button>
                  )}
                </>
              )}
              {!r.ended && (
                <>
                  <button
                    onClick={() =>
                      act(admin ? "stop" : "session", {
                        id: r.id,
                        action: "stop",
                      })
                    }
                  >
                    <Square />
                    Hentikan
                  </button>
                  {!admin && (
                    <button
                      onClick={() =>
                        act("session", { id: r.id, action: "logs" }, (v) =>
                          write(v.logs || "Log kosong"),
                        )
                      }
                    >
                      <Terminal />
                      Diagnosis jaringan
                    </button>
                  )}
                </>
              )}
              {admin &&
                a.permissions.includes("*") &&
                r.state !== "Starting" && (
                  <button
                    onClick={() => {
                      if (
                        confirm(
                          `Hapus permanen sesi ${r.name}? Koneksi diputus, dan data game serta cadangan RMS sesi ini ikut dihapus.`,
                        )
                      )
                        act("instances/delete", { id: r.id });
                    }}
                  >
                    <Trash2 /> Hapus sesi
                  </button>
                )}
            </div>
            {!admin && (
              <details>
                <summary>Restart otomatis</summary>
                <form
                  onSubmit={submit((b) =>
                    act("automation", {
                      id: r.id,
                      recover: !!b.recover,
                      minutes: b.minutes,
                    }),
                  )}
                >
                  <label>
                    <input
                      name="recover"
                      type="checkbox"
                      defaultChecked={r.recover}
                    />{" "}
                    Pulihkan jika proses berhenti
                  </label>
                  <label>
                    Interval (menit, kosongkan untuk menonaktifkan)
                    <input
                      type="number"
                      min="10"
                      max="10080"
                      name="minutes"
                      defaultValue={r.restart_minutes}
                    />
                  </label>
                  <button>Simpan</button>
                </form>
              </details>
            )}
          </>
        )}
      </List>
    );
  }
  function upload(game) {
    return (
      <form
        onSubmit={submit((_, el) =>
          run(async () => {
            const files = [...el.fileset.files],
              jars = files.filter((f) => /\.(jar|zip)$/i.test(f.name)),
              jads = files.filter((f) => /\.jad$/i.test(f.name));
            if (
              !jars.length ||
              jads.some(
                (j) =>
                  !jars.some(
                    (f) => f.name.slice(0, -4) === j.name.slice(0, -4),
                  ),
              )
            )
              throw Error(
                "Pilih ZIP atau JAR dengan JAD opsional yang namanya sama",
              );
            for (const jar of jars) {
              const fd = new FormData();
              fd.append("jar", jar);
              const jad = jads.find(
                (f) => f.name.slice(0, -4) === jar.name.slice(0, -4),
              );
              if (jad) fd.append("jad", jad);
              if (game) fd.append("game", game);
              await new Promise((resolve, reject) => {
                const x = new XMLHttpRequest();
                x.open("POST", "/api/games" + (admin ? "/upload" : ""));
                x.responseType = "json";
                x.upload.onprogress = (e) =>
                  percent(Math.round((e.loaded / e.total) * 100));
                x.onload = () =>
                  x.status === 200
                    ? resolve()
                    : reject(
                        Error(
                          x.response?.error || "Gagal memvalidasi " + jar.name,
                        ),
                      );
                x.onerror = () => reject(Error("Gagal mengunggah"));
                x.send(fd);
              });
            }
            location.reload();
          }),
        )}
      >
        <label>
          {game ? "Versi baru" : "Unggah JAR/JAD atau ZIP"}
          <input
            type="file"
            name="fileset"
            accept=".jar,.jad,.zip"
            multiple
            required
          />
        </label>
        {progress > 0 && <progress value={progress} max="100" />}
        <button>
          <UploadCloud />
          Unggah
        </button>
      </form>
    );
  }
  function packageForm(p = { active: true }) {
    return (
      <form
        onSubmit={submit((b) =>
          act("packages", {
            ...b,
            id: p.id,
            active: !!b.active,
          }),
        )}
      >
        {["name", "days", "slots", "price"].map((key, i) => (
          <label key={key}>
            {["Nama", "Hari", "Sesi", "Harga (Rp)"][i]}
            <input
              name={key}
              type={i ? "number" : "text"}
              min="1"
              defaultValue={p[key]}
              required
            />
          </label>
        ))}
        <label>
          Kuota AFK
          <input
            type="number"
            name="afk_slots"
            min="0"
            max="100"
            defaultValue={p.afk_slots ?? 1}
          />
        </label>
        <label>
          <input type="checkbox" name="active" defaultChecked={p.active} />{" "}
          Aktif
        </label>
        <button>Simpan paket</button>
      </form>
    );
  }
  if (k === "dashboard")
    return (
      <HomeGrid
        {...{ admin, active, stats, d, api, load, run, money, Countdown }}
      />
    );
  if (k === "dashboard" || k === "subscription")
    return (
      <>
        <h3>{admin ? "Pusat kendali" : "Halo, " + a.name}</h3>
        <div className="tiles">
          {stats.map(([n, v]) => (
            <article key={n}>
              <p>{n}</p>
              <h3>{v}</h3>
            </article>
          ))}
        </div>
        {!admin && (
          <div className="row">
            <a
              href={s ? "/packages#paket" : "/packages"}
              className="btn primary"
            >
              {s ? "Perpanjang masa aktif" : "Pilih Paket"}
            </a>
            <a href="/emulators#buat-sesi" className="btn">
              Buat sesi
            </a>
            <a href="/games" className="btn">
              Koleksi Game
            </a>
          </div>
        )}
        <h3>Sesi aktif</h3>
        {sessions(active)}
        <h3>Pembayaran terakhir</h3>
        <List items={invoices.slice(0, 3)}>
          {(i) => (
            <>
              {i.plan.name} · {money(i.total || i.plan.price)} · {i.status}
            </>
          )}
        </List>
      </>
    );
  if (k === "games")
    return (
      <>
        <article>
          {upload()}
          {admin && (
            <form onSubmit={submit((b) => act("games/category", b))}>
              <input name="name" required placeholder="Kategori baru" />
              <button>Tambah kategori</button>
            </form>
          )}
        </article>
        <div className="row">
          <input
            placeholder="Cari game…"
            value={search}
            onChange={(e) => filter(e.target.value)}
          />
          <select value={category} onChange={(e) => choose(e.target.value)}>
            <option value="">Semua genre</option>
            {d.categories.map((c) => (
              <option key={c.name}>{c.name}</option>
            ))}
          </select>
          {!admin && (
            <button onClick={() => star(!fav)}>
              <Heart fill={fav ? "currentColor" : "none"} />
              Favorit
            </button>
          )}
        </div>
        <List
          items={games.filter(
            (g) =>
              (!category || g.category === category) &&
              g.name.toLowerCase().includes(search.toLowerCase()) &&
              (!fav || d.favorites.some((f) => f.game === g.id)),
          )}
        >
          {(g) => {
            const liked = d.favorites?.some((f) => f.game === g.id);
            return (
              <>
                <h3>{g.name}</h3>
                <p>
                  {g.category} · {g.meta["MIDlet-Vendor"]} · v
                  {g.meta["MIDlet-Version"]} · {g.bytes} B · JAR
                  {g.jad ? " + JAD" : ""}
                </p>
                <p>{g.description}</p>
                <details>
                  <summary>
                    Manifest valid · Kompatibilitas belum dinilai
                  </summary>
                  <pre>
                    {JSON.stringify(g.meta, null, 2)}
                    <br />
                    SHA256 {g.sha}
                  </pre>
                </details>
                {admin ? (
                  <>
                    <form
                      onSubmit={submit((b) =>
                        act("games/edit", {
                          ...b,
                          id: g.id,
                          active: !!b.active,
                          needs_network: !!b.needs_network,
                        }),
                      )}
                    >
                      <input required name="name" defaultValue={g.name} />
                      <textarea
                        name="description"
                        defaultValue={g.description}
                        placeholder="Deskripsi"
                      />
                      <select name="category" defaultValue={g.category}>
                        {d.categories.map((c) => (
                          <option key={c.name}>{c.name}</option>
                        ))}
                      </select>
                      <label>
                        Profil template publik
                        <select
                          name="template_profile"
                          defaultValue={g.template_profile}
                        >
                          {d.profiles.map((profile) => (
                            <option key={profile.name}>{profile.name}</option>
                          ))}
                        </select>
                      </label>
                      <select name="current_id" defaultValue={g.current_id}>
                        {d.versions
                          .filter((v) => v.game === g.id)
                          .map((v) => (
                            <option key={v.id} value={v.id}>
                              v{v.meta["MIDlet-Version"]} · {date(v.created)}
                            </option>
                          ))}
                      </select>
                      <label>
                        <input
                          type="checkbox"
                          name="active"
                          defaultChecked={g.active}
                        />{" "}
                        Aktif
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          name="needs_network"
                          defaultChecked={g.needs_network}
                        />{" "}
                        Izinkan jaringan terbatas (mulai sesi berikutnya)
                      </label>
                      <button>Simpan</button>
                    </form>
                    {upload(g.id)}
                    <details>
                      <summary>Riwayat versi</summary>
                      {d.versions
                        .filter((v) => v.game === g.id)
                        .map((v) => (
                          <section key={v.id}>
                            <p>
                              {date(v.created)} · {v.bytes} B · SHA256 {v.sha}
                            </p>
                            {v.id !== g.current_id && (
                              <button
                                onClick={() =>
                                  confirm("Hapus versi ini secara permanen?") &&
                                  act("games/remove", { id: v.id })
                                }
                              >
                                Hapus versi lama
                              </button>
                            )}
                          </section>
                        ))}
                    </details>
                  </>
                ) : (
                  <form
                    onSubmit={submit((b) =>
                      act("start", { game: g.id, ...b }, () => go("emulators")),
                    )}
                  >
                    <select name="profile">
                      {d.profiles.map((p) => (
                        <option key={p.name}>{p.name}</option>
                      ))}
                    </select>
                    <div className="row">
                      <button className="primary">
                        <Play />
                        Mulai sesi
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          act("favorite", { game: g.id, on: !liked })
                        }
                      >
                        <Heart fill={liked ? "currentColor" : "none"} />
                        Favorit
                      </button>
                    </div>
                  </form>
                )}
              </>
            );
          }}
        </List>
      </>
    );
  if (k === "emulators" || k === "sessions")
    return (
      <>
        {!admin && <SessionBuilder data={d} request={api} reload={load} />}
        {admin && (
          <article>
            <h3>Buat sesi gratis</h3>
            <p>
              Sesi pribadi bisa dimainkan dari panel admin. Jika memilih
              pelanggan, sesi muncul di portal pelanggan tersebut.
            </p>
            {games.some((g) => g.active) ? (
              <form
                onSubmit={submit((b) =>
                  act("instances", { ...b, afk, customer: b.customer || null }),
                )}
              >
                <label>
                  Pemilik sesi
                  <select name="customer">
                    <option value="">Akun admin ini</option>
                    {d.users
                      .filter((u) => !u.suspended)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.email}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Game
                  <select name="game" required>
                    {games
                      .filter((g) => g.active)
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Profil
                  <select name="profile" required>
                    {d.profiles.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <RegionField regions={d.regions} />
                <Options api={api} value={afk} onChange={setAfk} />
                <button className="primary">Buat sesi gratis</button>
              </form>
            ) : (
              <p>
                Unggah dan aktifkan game publik di menu Koleksi Game terlebih
                dahulu.
              </p>
            )}
          </article>
        )}
        {log && <pre>{log}</pre>}
        {!admin && <h3 id="daftar-sesi">Daftar sesi</h3>}
        {sessions(runs)}
      </>
    );
  function confirmPackage(p, method) {
    const currentExtra = s ? s.quota - s.slots : 0;
    const quotaAfter = s?.quota ?? p.slots + currentExtra;
    const details = `Paket berlaku ${p.days} hari${s ? " tambahan" : ""}, dengan ${p.slots} slot sesi bersamaan.${s ? " Kuota baru mulai setelah masa aktif berakhir. Sesi melebihi batas baru akan dihentikan." : ""}`;
    const full =
      s && s.used >= quotaAfter
        ? " Semua slot setelah pembelian masih terpakai. Hentikan sesi aktif untuk membuka slot."
        : "";
    return confirm(
      `Beli paket ${p.name} seharga ${money(p.price)} lewat ${method}?\n\n${details}${full}`,
    );
  }
  if (k === "packages")
    return admin ? (
      <>
        <details>
          <summary>Paket baru</summary>
          {packageForm()}
        </details>
        <List items={d.packages}>
          {(p) => (
            <details>
              <summary>
                {p.name} · {money(p.price)}
              </summary>
              {packageForm(p)}
              {p.active && a.role === "superadmin" && (
                <form
                  onSubmit={submit((b, f) => {
                    f.reset();
                    run(async () => {
                      const v = await api("packages/voucher", {
                        ...b,
                        id: p.id,
                      });
                      prompt(
                        "Simpan voucher sekali pakai · berlaku 7 hari",
                        v.code,
                      );
                    });
                  })}
                >
                  <input
                    name="password"
                    type="password"
                    required
                    placeholder="Kata sandi admin"
                  />
                  <input name="otp" required placeholder="2FA" />
                  <button>Buat voucher</button>
                </form>
              )}
            </details>
          )}
        </List>
      </>
    ) : (
      <>
        <article>
          <h3>Saldo: {money(balance)}</h3>
          <p>
            {s
              ? `Paket aktif: ${s.name} · ${s.used} / ${s.quota} slot terpakai`
              : "Belum ada paket yang aktif."}
          </p>
          {s && (
            <>
              <p>Berlaku hingga {date(s.expires)}.</p>
              {d.periods?.map((p) => (
                <p key={p.starts}>
                  {date(p.starts)} – {date(p.ends)}: {p.name}, {p.slots} slot ·
                  AFK {p.afk_slots}
                </p>
              ))}
              <a
                className="btn"
                href={
                  s.used >= s.quota
                    ? "/emulators#daftar-sesi"
                    : "/emulators#buat-sesi"
                }
              >
                {s.used >= s.quota
                  ? "Lihat sesi yang memakai slot"
                  : "Buka sesi emulator"}
              </a>
            </>
          )}
          <a className="btn" href="/payments">
            Top up saldo
          </a>
        </article>
        <Plans
          plans={plans}
          title={
            s
              ? "Perpanjang atau ganti paket"
              : "Pilih paket dan langsung aktif setelah bayar"
          }
          label={s ? "Perpanjang dengan saldo" : "Beli dengan saldo"}
          buy={(p) => {
            if (BigInt(balance) < BigInt(p.price))
              return tell("Saldo belum cukup. Top up di menu Pembayaran.");
            if (confirmPackage(p, "saldo"))
              act("wallet/buy", {
                id: p.id,
                price: p.price,
                requestId: crypto.randomUUID(),
              });
          }}
          extra={
            d.methods?.length
              ? (p) => (
                  <form
                    onSubmit={submit((b) => {
                      if (
                        confirmPackage(
                          p,
                          b.method.replace("_", " ").toUpperCase(),
                        )
                      )
                        act("purchase", { ...b, id: p.id }, () =>
                          go("payments"),
                        );
                    })}
                  >
                    <PaymentChoice methods={d.methods} price={p.price}>
                      {(_, invalid) => (
                        <button disabled={invalid}>
                          {s ? "Perpanjang online" : "Bayar online"}
                        </button>
                      )}
                    </PaymentChoice>
                  </form>
                )
              : null
          }
        />
      </>
    );
  if (k === "payment-events" && admin)
    return <PaymentEvents {...{ api, run, tell }} />;
  if (k === "payments")
    return (
      <>
        {!admin && (
          <>
            <article>
              <h3>Saldo: {money(balance)}</h3>
              <form
                onSubmit={submit((b, f) =>
                  act("voucher", b, () => {
                    f.reset();
                    go("packages");
                  }),
                )}
              >
                <input name="code" placeholder="Kode voucher VNC" required />
                <button>Tukar voucher</button>
              </form>
              <form onSubmit={submit((b) => act("wallet/topup", b))}>
                <PaymentChoice methods={d.methods}>
                  {(_, invalid) => (
                    <button className="primary" disabled={invalid}>
                      Buat pembayaran top up
                    </button>
                  )}
                </PaymentChoice>
              </form>
              <p>Saldo masuk setelah pembayaran terverifikasi.</p>
              <a href="/packages">Lihat paket</a>
            </article>
            <h3>Riwayat saldo</h3>
            <List items={d.wallet?.entries}>
              {(entry) => (
                <>
                  <strong>
                    {entry.kind === "purchase"
                      ? "Pembelian paket"
                      : entry.kind === "credit"
                        ? "Saldo dari admin"
                        : {
                            account_purchase: "Pembelian akun cloud",
                            account_refund: "Pengembalian akun cloud",
                            vps: "Pembelian VPS",
                            refund: "Pengembalian VPS",
                            renew: "Perpanjangan VPS",
                          }[entry.kind] || "Top up saldo"}
                  </strong>
                  <p>
                    {entry.note} · {date(entry.created)} · {money(entry.amount)}{" "}
                    · Sisa {money(entry.balance_after)}
                  </p>
                </>
              )}
            </List>
          </>
        )}
        <h3>Pembayaran</h3>
        <List items={invoices}>
          {(i) => (
            <>
              <h3>
                {money(i.total || i.plan.price)} · {i.status}
              </h3>
              <p>
                {i.plan.name} · {date(i.created)} · {i.id}
              </p>
              <p>
                {admin && i.gateway + " · "}
                {i.method.replace("_", " ").toUpperCase()}
              </p>
              {!admin && ["EXPIRED", "FAILED"].includes(i.status) && (
                <a
                  className="btn"
                  href={
                    {
                      topup: "/payments",
                      package: "/packages",
                      cloud_account: "/cloud-accounts",
                      vps: "/vps",
                    }[i.kind]
                  }
                >
                  Buat pembayaran baru
                </a>
              )}
              {i.status === "PENDING" && (
                <>
                  {!admin && <Instrument key={i.id} invoice={i} />}
                  <Countdown end={i.expires} />
                  {!admin && (
                    <p>
                      Pembayaran diperiksa otomatis. Halaman ini akan
                      memperbarui status setelah gateway mengonfirmasi
                      pembayaran.
                    </p>
                  )}
                </>
              )}
              {i.status !== "PAID" && i.gateway !== "zetapay" && (
                <button onClick={() => act("check", { id: i.id })}>
                  Cek status
                </button>
              )}
            </>
          )}
        </List>
      </>
    );
  if (k === "profile")
    return (
      <article>
        <p>{a.email}</p>
        <button onClick={() => act("logout-all", {}, () => go("login"))}>
          Keluar dari semua perangkat
        </button>
        <form onSubmit={submit((b) => act("profile", b))}>
          <label>
            Nama
            <input required name="name" defaultValue={a.name} />
          </label>
          <label>
            Tema
            <select name="theme" defaultValue={a.theme}>
              {[
                "Midnight Glass",
                "Aurora Glass",
                "Light Glass",
                "Dark Minimal",
              ].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            Kata sandi saat ini
            <input type="password" name="old" />
          </label>
          <label>
            Kata sandi baru (opsional)
            <input name="password" type="password" minLength="12" />
          </label>
          <button>Simpan</button>
        </form>
      </article>
    );
  if (k === "support")
    return (
      <>
        {!admin && (
          <article>
            <a href="https://wa.me/6285762554515">WhatsApp · 085762554515</a>
            <form onSubmit={submit((b) => act("support", b))}>
              <textarea
                required
                name="question"
                placeholder="Jelaskan masalahmu"
              />
              <button>Kirim tiket</button>
            </form>
          </article>
        )}
        <List items={tickets}>
          {(t) => (
            <>
              <h3>
                #{t.id} · {date(t.created)}
              </h3>
              <p>{t.question}</p>
              {t.answer ||
                (admin ? (
                  <form
                    onSubmit={submit((b) => act("support", { ...b, id: t.id }))}
                  >
                    <textarea required name="answer" />
                    <button>Balas</button>
                  </form>
                ) : (
                  "Menunggu balasan"
                ))}
            </>
          )}
        </List>
      </>
    );
  if (k === "notifications")
    return admin ? (
      <form onSubmit={submit((b) => act("notifications", b))}>
        <input required name="message" placeholder="Pengumuman" />
        <button>Kirim ke semua pelanggan</button>
      </form>
    ) : (
      <>
        <button onClick={() => act("read", {})}>Tandai semua dibaca</button>
        <List items={notes}>
          {(n) => (
            <>
              {!n.seen && "● "}
              {n.message} · {date(n.created)}
            </>
          )}
        </List>
      </>
    );
  if (k === "users")
    return (
      <>
        <input
          placeholder="Cari email"
          onChange={(e) => filter(e.target.value)}
        />
        <List items={d.users.filter((u) => u.email.includes(search))}>
          {(u) => (
            <>
              <h3>
                #{u.id} {u.name}
              </h3>
              <p>
                {u.email} · Berakhir {date(u.expires)} · Saldo{" "}
                {money(u.balance)}
              </p>
              <button
                onClick={() =>
                  act("users", { id: u.id, suspended: !u.suspended })
                }
              >
                {u.suspended ? "Aktifkan" : "Tangguhkan"}
              </button>
              <button
                onClick={() => {
                  if (
                    !u.vnc_ip_lock ||
                    confirm(
                      "Semua IP dapat mencoba masuk ke VNC publik. Lalu lintas tidak terenkripsi. Lanjutkan?",
                    )
                  )
                    act("users/vnc-lock", { id: u.id, lock: !u.vnc_ip_lock });
                }}
              >
                {u.vnc_ip_lock
                  ? "Izinkan semua IP VNC publik"
                  : "Batasi kembali IP VNC publik"}
              </button>
              <form
                onSubmit={submit((b) => act("users/vpn", { ...b, id: u.id }))}
              >
                <label>
                  IP WireGuard pelanggan (kosongkan untuk mencabut)
                  <input
                    name="ip"
                    placeholder="10.77.0.2"
                    defaultValue={u.vpn_ip || ""}
                  />
                </label>
                <button>Simpan IP VPN</button>
              </form>
              <form
                onSubmit={submit((b) => {
                  if (confirm(`Tambah ${money(b.amount)} untuk ${u.email}?`))
                    act("wallet/credit", {
                      ...b,
                      id: u.id,
                      requestId: crypto.randomUUID(),
                    });
                })}
              >
                <label>
                  Tambah saldo (Rp)
                  <input
                    type="text"
                    inputMode="numeric"
                    name="amount"
                    pattern="[1-9][0-9]{0,19}"
                    maxLength="20"
                    required
                  />
                </label>
                <label>
                  Catatan saldo
                  <input name="note" maxLength="150" required />
                </label>
                <button>Tambah saldo</button>
              </form>
              <form onSubmit={submit((b) => act("users", { ...b, id: u.id }))}>
                <select required name="pid">
                  {d.packages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button>Berikan akses gratis</button>
              </form>
            </>
          )}
        </List>
      </>
    );
  if (k === "monitoring")
    return (
      <>
        <article>
          RAM {Math.round(d.system.ram * 100)}% · Disk{" "}
          {Math.round(d.system.disk * 100)}% · Beban 1 menit {d.system.load} ·
          Uptime {Math.floor(d.system.uptime / 3600)} jam
        </article>
        {admin && (
          <RegionSetup regions={d.regions} request={api} reload={load} />
        )}
      </>
    );
  if (k === "settings")
    return (
      <>
        <Presets api={api} tell={tell} />
        <article>
          <h3>Peran admin</h3>
          {d.roles.map((r) => (
            <p key={r.name}>
              {r.name}: {r.permissions.join(", ")}
            </p>
          ))}
          <form
            onSubmit={submit((b) =>
              act("roles", {
                name: b.name,
                permissions: ["games", "support"].filter((key) => b[key]),
              }),
            )}
          >
            <input
              placeholder="Nama peran baru atau lama"
              name="name"
              required
            />
            <label>
              <input type="checkbox" name="games" /> Koleksi Game
            </label>
            <label>
              <input type="checkbox" name="support" /> Bantuan
            </label>
            <button>Simpan peran</button>
          </form>
        </article>
        <article>
          <h3>Akun admin</h3>
          {d.admins.map((x) => (
            <p key={x.id}>
              {x.email} · {x.role}
            </p>
          ))}
          <form onSubmit={submit((b) => act("admins", b))}>
            <input type="email" name="email" placeholder="Email" required />
            <input
              type="password"
              name="password"
              placeholder="Kata sandi"
              required
              minLength="12"
            />
            <select name="role">
              {d.roles
                .filter((r) => r.name !== "superadmin")
                .map((r) => (
                  <option key={r.name}>{r.name}</option>
                ))}
            </select>
            <button>Tambah admin</button>
          </form>
        </article>
        <article>
          <h3>Preset gamepad global</h3>
          <p>Gunakan nama yang sama untuk mengganti preset.</p>
          <form
            onSubmit={submit((b) => {
              try {
                act("presets", {
                  ...b,
                  config: JSON.parse(b.config),
                  is_default: !!b.is_default,
                });
              } catch {
                tell("JSON tidak valid");
              }
            })}
          >
            <input required name="name" placeholder="Nama preset" />
            <textarea
              required
              name="config"
              rows="7"
              defaultValue={JSON.stringify(
                {
                  sensitivity: 18,
                  buttons: [
                    {
                      label: "OK",
                      code: "Enter",
                      size: 48,
                      x: 50,
                      y: 50,
                      opacity: 0.85,
                      round: true,
                      color: "#3050aa",
                    },
                  ],
                },
                null,
                2,
              )}
            />
            <label>
              <input name="is_default" type="checkbox" /> Gunakan sebagai
              default
            </label>
            <button>Simpan preset</button>
          </form>
          {d.presets.map((p) => (
            <details key={p.id}>
              <summary>{p.name}</summary>
              <pre>{JSON.stringify(p.config, null, 2)}</pre>
            </details>
          ))}
        </article>
      </>
    );
  if (k === "backups")
    return (
      <>
        <p>
          PostgreSQL, JAR, JAD dan cadangan RMS yang sudah tersimpan. Berkas
          volume aktif tidak disalin.
        </p>
        <button onClick={() => act("backups", {})}>Cadangkan sekarang</button>
        <List items={d.backups}>
          {(j) => (
            <>
              {date(j.created)} · {j.status} · {j.bytes || 0} B
            </>
          )}
        </List>
      </>
    );
  if (k === "audit-logs") {
    const rows = d.audit.filter((r) =>
      Object.values(r).join(" ").toLowerCase().includes(search.toLowerCase()),
    );
    return (
      <>
        <input
          placeholder="Cari aktivitas, tanggal ISO, atau email"
          onChange={(e) => filter(e.target.value)}
        />
        <button
          onClick={() => {
            const csv = rows
              .map((r) =>
                [r.created, r.email, r.action]
                  .map(
                    (v) =>
                      '"' +
                      v.replace(/^[=+@-]/, "'$&").replaceAll('"', '""') +
                      '"',
                  )
                  .join(","),
              )
              .join("\r\n");
            const a = document.createElement("a");
            a.href = URL.createObjectURL(
              new Blob(["Tanggal,Email,Aktivitas\r\n" + csv], {
                type: "text/csv",
              }),
            );
            a.download = "audit.csv";
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 5000);
          }}
        >
          Unduh CSV
        </button>
        <List items={rows}>
          {(r) => (
            <>
              {date(r.created)} · {r.email} · {r.action}
            </>
          )}
        </List>
      </>
    );
  }
  return <p>Halaman belum tersedia.</p>;
}
