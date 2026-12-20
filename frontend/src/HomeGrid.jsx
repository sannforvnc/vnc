import React, { useEffect, useState, useRef } from "react";
import {
  Search,
  Gamepad2,
  Clock,
  Wallet,
  Cloud,
  Radio,
  Moon,
  Bell,
  LifeBuoy,
  SlidersHorizontal,
} from "lucide-react";

function useFleet(admin, api) {
  const [list, set] = useState();
  useEffect(() => {
    let live = true;
    if (!admin)
      api("vps")
        .then((x) => {
          if (live) set(x);
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [admin, api]);
  return list;
}
export function QuickFind({ links, routes, data, admin, api }) {
  const modal = useRef(),
    [term, set] = useState(""),
    fleet = useFleet(admin, api);
  useEffect(() => {
    const key = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        modal.current.showModal();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const entries = [
    ...links.map((k) => [routes[k][0], "/" + k]),
    ...(!admin
      ? (data.runs || [])
          .filter((r) => !r.ended)
          .map((r) => [r.name, "/play/" + r.id])
      : []),
    ...(fleet || []).map((o) => [
      o.name + " · " + (o.location || "Lokasi"),
      "/my-vps#" + o.id,
    ]),
  ];
  return (
    <>
      <button
        className="findHome"
        aria-label="Cari"
        onClick={() => modal.current.showModal()}
      >
        <Search size={19} />
        <span>Cari · Ctrl K</span>
      </button>
      <nav className="homeNav">
        {(admin
          ? ["dashboard", "users", "monitoring", "cloud", "settings"]
          : ["dashboard", "emulators", "my-vps", "payments", "profile"]
        )
          .filter((k) => links.includes(k))
          .map((k, i) => (
            <a href={"/" + k} key={k}>
              {admin
                ? routes[k][0]
                : ["Beranda", "Sesi", "VPS", "Dompet", "Akun"][i]}
            </a>
          ))}
      </nav>
      <dialog className="homeDialog" ref={modal}>
        <div className="between">
          <h3>Pencarian cepat</h3>
          <button onClick={() => modal.current.close()}>Tutup</button>
        </div>
        <input
          autoFocus
          placeholder="Halaman, sesi atau VPS"
          value={term}
          onChange={(e) => set(e.target.value)}
        />
        {entries
          .filter(([n]) => n?.toLowerCase().includes(term.toLowerCase()))
          .map(([n, url]) => (
            <a key={url} href={url}>
              {n}
            </a>
          ))}
      </dialog>
    </>
  );
}
const defaults = {
  order: [0, 1, 2, 3, 4, 5, 6, 7],
  hidden: [],
  accent: "iris",
};
export function HomeGrid({
  admin,
  active,
  stats,
  d,
  api,
  load,
  run,
  money,
  Countdown,
}) {
  const [region, recommend] = useState();
  useEffect(() => {
    if (!admin)
      api("placement")
        .then((d) => recommend(d.regions.find((r) => r.status === "Online")))
        .catch(() => {});
  }, [admin, api]);
  const { sub: s, account: a } = d,
    first = active[0],
    fleet = useFleet(admin, api);
  const hour = (new Date().getUTCHours() + 7) % 24;
  const [layout, set] = useState(a.home_layout || defaults),
    edit = useRef();
  const tiles = admin
    ? stats.map(([label, v], i) => [
        label,
        [Gamepad2, Radio, Wallet, Moon][i],
        v,
        ["users", "users", "payments", "emulators"][i],
        "Buka",
      ])
    : [
        [
          "Sesi aktif",
          Gamepad2,
          first?.name || "Belum ada sesi",
          first ? "play/" + first.id : "emulators",
          first ? "Lanjutkan main" : "Buat sesi",
        ],
        [
          "Paket & masa aktif",
          Clock,
          s ? (
            <>
              <span
                className="meter"
                style={{ "--fill": 100 * Math.min(1, s.used / s.quota) + "%" }}
              >
                {s.used}/{s.quota}
              </span>
              {s.name}
              <br />
              <Countdown end={s.expires} />
            </>
          ) : (
            "Belum aktif"
          ),
          "packages",
          s ? "Perpanjang" : "Pilih paket",
        ],
        ["Saldo", Wallet, money(d.wallet?.balance || 0), "payments", "Top up"],
        [
          "VPS Saya",
          Cloud,
          fleet
            ? fleet.filter((x) => x.status === "active").length + " aktif"
            : "Kelola VPS",
          "my-vps",
          "Buka VPS",
        ],
        [
          "Status region",
          Radio,
          region ? (
            <>
              {region.name}
              <small>Direkomendasikan</small>
            </>
          ) : (
            "Cek ketersediaan"
          ),
          "status",
          "Semua lokasi",
        ],
        [
          "AFK",
          Moon,
          active.filter((r) => r.afk?.mode && r.afk.mode !== "normal").length +
            " otomatis",
          "emulators",
          "Atur sesi",
        ],
        [
          "Notifikasi",
          Bell,
          (d.notes || []).filter((n) => !n.seen).length + " baru",
          "notifications",
          "Lihat semua",
        ],
        [
          "Bantuan",
          LifeBuoy,
          navigator.onLine ? "Perangkat online" : "Periksa internet",
          "support",
          "Tutorial & bantuan",
        ],
      ];
  const move = (id, i) => {
    const order = [...layout.order];
    order.splice(i, 1);
    order.splice(i - 1, 0, id);
    set({ ...layout, order });
  };
  return (
    <section className="homeGrid">
      <header>
        <div>
          <small>{admin ? "PUSAT KENDALI" : "BERANDA"} · WIB</small>
          <h1>
            Selamat{" "}
            {hour < 4
              ? "malam"
              : hour < 11
                ? "pagi"
                : hour < 15
                  ? "siang"
                  : hour < 18
                    ? "sore"
                    : "malam"}
            , {a.name || "Admin"}!
          </h1>
        </div>
        {!admin && (
          <button onClick={() => edit.current.showModal()}>
            <SlidersHorizontal size={18} /> Atur
          </button>
        )}
      </header>
      <div className="bento">
        {(admin
          ? [0, 1, 2, 3]
          : layout.order.filter((i) => !layout.hidden.includes(i))
        ).map((i) => {
          const [label, Icon, v, url, action] = tiles[i];
          return (
            <article key={i} className={"panel" + i}>
              <div>
                <Icon size={21} /> {label}
              </div>
              <strong>{v ?? "—"}</strong>
              <a className="btn" href={"/" + url}>
                {action} →
              </a>
            </article>
          );
        })}
      </div>
      {!admin && (
        <dialog className="homeDialog" ref={edit}>
          <h3>Atur beranda</h3>
          <label>
            Aksen
            <select
              value={layout.accent}
              onChange={(e) => set({ ...layout, accent: e.target.value })}
            >
              <option value="iris">Iris</option>
              <option value="sea">Laut</option>
              <option value="rose">Mawar</option>
            </select>
          </label>
          {layout.order.map((id, i) => (
            <div key={id} className="between">
              <label>
                <input
                  type="checkbox"
                  checked={!layout.hidden.includes(id)}
                  onChange={(e) =>
                    set({
                      ...layout,
                      hidden: e.target.checked
                        ? layout.hidden.filter((x) => x !== id)
                        : [...layout.hidden, id],
                    })
                  }
                />
                {tiles[id][0]}
              </label>
              <button disabled={!i} onClick={() => move(id, i)}>
                Naik
              </button>
            </div>
          ))}
          <button
            onClick={() => {
              set(a.home_layout || defaults);
              edit.current.close();
            }}
          >
            Batal
          </button>
          <button
            className="primary"
            onClick={() =>
              run(async () => {
                await api("home-layout", layout);
                await load();
                edit.current.close();
              })
            }
          >
            Simpan
          </button>
        </dialog>
      )}
    </section>
  );
}
