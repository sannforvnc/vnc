import { Options, normal } from "./Afk";
import React, { useState } from "react";
import { Layers, Library, Play, UploadCloud, Globe2 } from "lucide-react";

const modes = [
  ["template", "Template siap pakai", Layers],
  ["upload", "Unggah JAR sendiri", UploadCloud],
  ["library", "File saya", Library],
];

export default function SessionBuilder({ data, request, reload }) {
  const [afk, setAfk] = useState(normal);
  const [mode, setMode] = useState("template");
  const [search, setSearch] = useState("");
  const [template, setTemplate] = useState("");
  const [privateGame, setPrivateGame] = useState("");
  const [pending, setPending] = useState("");
  const [message, setMessage] = useState(null);
  const quota = data.sub?.quota ?? 0;
  const available = Math.max(0, quota - (data.sub?.used ?? 0));
  const templates = data.games.filter(
    (game) =>
      game.owner === null &&
      game.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const selected = templates.find((game) => String(game.id) === template);
  const privateGames = data.games.filter(
    (game) => game.owner === data.account.id,
  );
  const owned = privateGames.some((game) => String(game.id) === privateGame);
  const profiles = data.profiles;

  function switchMode(next) {
    setMode(next);
    setMessage(null);
  }

  async function submit(event) {
    event.preventDefault();
    if (pending || !available) return;
    const fields = new FormData(event.currentTarget);
    let region = fields.get("region") || null;
    let saved = false;
    try {
      setMessage(null);
      setPending(
        mode === "upload" ? "Memeriksa file…" : "Menyalakan emulator…",
      );
      if (region === "auto") {
        const online = mode === "template" && selected?.needs_network;
        const best = (await request("placement")).regions.find(
          (r) => r.status === "Online" && (!online || r.gameNetwork),
        );
        if (!best && online)
          throw Error(
            "Belum ada slot dengan jaringan game aktif. Hubungi admin untuk memeriksa jaringan region.",
          );
        if (!best)
          throw Error("Semua region sedang penuh atau dalam perawatan.");
        region = best.id || null;
      }
      if (mode === "template") {
        if (!selected) return;
        await request("start/template", {
          afk,
          game: selected.id,
          region,
          profile: fields.get("profile") || null,
        });
      } else {
        let game = Number(privateGame);
        if (mode === "upload") {
          const jar = fields.get("jar");
          const jad = fields.get("jad");
          if (
            !jar?.size ||
            !/\.(jar|zip)$/i.test(jar.name) ||
            jar.size > 8 * 1024 ** 2
          )
            throw Error("Pilih JAR J2ME atau ZIP berukuran maksimal 8 MiB.");
          if (jad?.size && (!/\.jad$/i.test(jad.name) || jad.size > 65536))
            throw Error("Gunakan file JAD berukuran maksimal 64 KiB.");
          const upload = new FormData();
          upload.set("jar", jar);
          if (jad?.size) {
            if (/\.zip$/i.test(jar.name))
              throw Error("Untuk ZIP, letakkan JAD di dalam arsip.");
            upload.set("jad", jad);
          }
          ({ game } = await request("games", upload));
          setPrivateGame(String(game));
          setMode("library");
          saved = true;
          setPending("Menyalakan emulator…");
        } else if (!owned) return;
        await request("start", {
          game,
          afk,
          region,
          profile: fields.get("profile"),
        });
      }
      setMessage({
        text: "Sesi siap. Pilih Main di Web atau RealVNC Viewer di daftar sesi.",
      });
    } catch (error) {
      setMessage({
        error: true,
        text: (saved ? "JAR tersimpan di File saya. " : "") + error.message,
      });
    } finally {
      await reload();
      setPending("");
    }
  }

  return (
    <article className="session-builder" id="buat-sesi">
      <h3>Buat sesi</h3>
      {quota === 0 ? (
        <>
          <p>Aktifkan paket untuk membuat sesi emulator baru.</p>
          <a className="btn primary" href="/packages">
            Lihat paket
          </a>
        </>
      ) : (
        <>
          <p>
            {available} dari {quota} slot paket tersedia.
          </p>
          {available === 0 && (
            <>
              <p>
                Paket aktif. Semua slot sedang dipakai. Hentikan sesi aktif atau
                pilih paket dengan lebih banyak slot untuk membuat sesi baru.
              </p>
              <a className="btn" href="#daftar-sesi">
                Lihat daftar sesi
              </a>
            </>
          )}
        </>
      )}
      {available > 0 && (
        <>
          <div className="session-modes" role="group" aria-label="Sumber game">
            {modes.map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                className={mode === id ? "chosen" : ""}
                aria-pressed={mode === id}
                disabled={!!pending}
                onClick={() => switchMode(id)}
              >
                <Icon aria-hidden="true" /> {label}
              </button>
            ))}
          </div>
          <form onSubmit={submit}>
            <fieldset disabled={!!pending} className="session-fields">
              <RegionField auto regions={data.regions} />
              {mode === "template" && (
                <>
                  <label>
                    Cari template
                    <input
                      type="search"
                      value={search}
                      placeholder="Nama game"
                      onChange={(event) => setSearch(event.target.value)}
                    />
                  </label>
                  {templates.length ? (
                    <label>
                      Pilih template
                      <select
                        value={selected ? template : ""}
                        required
                        onChange={(event) => setTemplate(event.target.value)}
                      >
                        <option value="">Pilih game</option>
                        {templates.map((game) => (
                          <option key={game.id} value={game.id}>
                            {game.name} · {game.template_profile}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <p>
                      {search.trim()
                        ? "Tidak ada template yang cocok."
                        : "Belum ada template publik. Unggah JAR sendiri untuk mulai."}
                    </p>
                  )}
                  {selected && (
                    <ProfileField
                      key={selected.id}
                      profiles={profiles}
                      recommended={selected.template_profile}
                    />
                  )}
                </>
              )}
              {mode === "upload" && (
                <>
                  <p>
                    Gunakan JAR Java J2ME yang boleh Anda gunakan. File ini
                    hanya muncul di koleksi Anda.
                  </p>
                  <label>
                    File JAR atau ZIP (maks. 8 MiB)
                    <input type="file" name="jar" accept=".jar,.zip" required />
                  </label>
                  <label>
                    File JAD (opsional, untuk unggahan JAR)
                    <input type="file" name="jad" accept=".jad" />
                  </label>
                </>
              )}
              {mode === "library" &&
                (privateGames.length ? (
                  <label>
                    Pilih game pribadi
                    <select
                      value={owned ? privateGame : ""}
                      required
                      onChange={(event) => setPrivateGame(event.target.value)}
                    >
                      <option value="">Pilih game</option>
                      {privateGames.map((game) => (
                        <option key={game.id} value={game.id}>
                          {game.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p>
                    Belum ada game pribadi. Gunakan opsi Unggah JAR sendiri.
                  </p>
                ))}
              {mode !== "template" &&
                (mode === "upload" || privateGames.length > 0) && (
                  <ProfileField profiles={profiles} />
                )}
              <Options value={afk} onChange={setAfk} api={request} />
              <button
                className="primary"
                disabled={
                  !!pending ||
                  (mode === "template" && !selected) ||
                  (mode === "library" && !owned)
                }
              >
                <Play aria-hidden="true" />
                {pending ||
                  (mode === "upload" ? "Unggah dan mulai sesi" : "Mulai sesi")}
              </button>
            </fieldset>
          </form>
        </>
      )}
      {pending && <p role="status">{pending}</p>}
      {message && (
        <p role={message.error ? "alert" : "status"}>
          {message.text}{" "}
          {!message.error && <a href="#daftar-sesi">Lihat daftar sesi</a>}
        </p>
      )}
    </article>
  );
}

export function RegionField({ regions = [], auto = false }) {
  const [status, setStatus] = useState([]);
  const [value, select] = useState(auto ? "auto" : "");
  React.useEffect(() => {
    let active = true;
    fetch("/api/status")
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => {
        if (active) setStatus(data.regions || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const nodes = [{ id: "", name: "Server utama" }, ...regions];
  return (
    <fieldset className="region-picker">
      <legend>Lokasi region</legend>
      <p>Pilih lokasi untuk menjalankan sesi.</p>
      <div className="region-options">
        {auto && (
          <label
            className={"option-card " + (value === "auto" ? "selected" : "")}
          >
            <input
              type="radio"
              name="region"
              value="auto"
              checked={value === "auto"}
              onChange={() => select("auto")}
            />
            <span className="region-icon">
              <Globe2 />
            </span>
            <span>
              <strong>Pilih otomatis</strong>
              <small>Region tersedia dipilih untukmu</small>
            </span>
          </label>
        )}
        {nodes.map((r) => {
          const state = status.find((item) => item.id === r.id);
          const disabled =
            r.online === false || (state && state.status !== "Online");
          return (
            <label
              key={r.id || "main"}
              className={
                "option-card " +
                (value === r.id ? "selected" : "") +
                (disabled ? " unavailable" : "")
              }
            >
              <input
                type="radio"
                name="region"
                value={r.id}
                checked={value === r.id}
                disabled={disabled}
                onChange={() => select(r.id)}
              />
              <span className="region-icon">
                <Globe2 />
              </span>
              <span>
                <strong>{r.name}</strong>
                <small>
                  {disabled
                    ? "Tidak tersedia"
                    : state
                      ? "Tersedia"
                      : "Status belum diketahui"}
                </small>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function ProfileField({
  profiles = [],
  recommended,
  initial = recommended || "Generic MIDP 2.0",
}) {
  return (
    <label>
      Profil perangkat
      <select name="profile" defaultValue={initial}>
        {recommended && (
          <option value={recommended}>Rekomendasi · {recommended}</option>
        )}
        {profiles
          .filter((p) => p.name !== recommended)
          .map((p) => (
            <option key={p.name} value={p.name}>
              {p.name} ({p.width}×{p.height})
            </option>
          ))}
      </select>
    </label>
  );
}
