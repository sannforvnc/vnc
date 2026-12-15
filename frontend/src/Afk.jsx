import { RecoveryOptions } from "./Safety";
import React, { useState, useEffect } from "react";
export const normal = {
  mode: "normal",
  sequence: "52",
  slot: 1,
  limit: 10,
  attempts: 5,
  freeze: 10,
};
function usePresets(api) {
  const [list, set] = useState([]);
  useEffect(() => {
    api("afk-presets")
      .then(set)
      .catch(() => set([]));
  }, []);
  return list;
}
export function Presets({ api, tell }) {
  const presets = usePresets(api);
  return (
    <article>
      <h3>Jadwal jeda AFK</h3>
      <p>Jam contoh. Sesuaikan dengan pengumuman server sebelum digunakan.</p>
      {presets.map((p) => (
        <form
          key={p.name}
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api("afk-presets", {
                name: p.name,
                ...Object.fromEntries(new FormData(e.target)),
              });
              tell("Jadwal disimpan");
            } catch (e) {
              tell(e.message);
            }
          }}
        >
          <strong>{p.name}</strong>
          <WindowFields p={p} />
          <button>Simpan jadwal</button>
        </form>
      ))}
    </article>
  );
}
function WindowFields({ p, change }) {
  return [
    ["start_time", "Mulai", "time"],
    ["minutes", "Durasi (menit)", "number"],
    ["zone", "Zona waktu", "text"],
  ].map(([k, l, t]) => (
    <label key={k}>
      {l}
      <input
        required
        name={k}
        type={t}
        min={t === "number" ? 1 : undefined}
        max={t === "number" ? 1439 : undefined}
        defaultValue={p[k]}
        onChange={(e) => change?.({ ...p, [k]: e.target.value })}
      />
    </label>
  ));
}
export function Options({ value: c, onChange: set, api }) {
  const presets = usePresets(api);
  const [preset, choose] = useState(c.pause ? "custom" : "");
  const change = (k, v) => set({ ...c, [k]: v });
  return (
    <fieldset>
      <label>
        Fitur
        <select value={c.mode} onChange={(e) => change("mode", e.target.value)}>
          <option value="normal">Normal</option>
          <option value="kill">Kill / Auto Hunt</option>
          <option value="revive">Revive</option>
          <option value="relog">Revive + Relog</option>
        </select>
      </label>
      {c.mode !== "normal" && (
        <>
          <p>
            Otomatisasi dapat melanggar aturan server. Risiko akun ditanggung
            pengguna.
          </p>
          <RecoveryOptions c={c} change={change} />
          <label>
            Urutan tombol (5 = OK, 1–3 = skill)
            <input
              required
              pattern="[5123]+"
              maxLength={12}
              value={c.sequence}
              onChange={(e) => change("sequence", e.target.value)}
            />
          </label>
          {c.mode === "relog" && (
            <>
              <label>
                Slot karakter (asumsi)
                <select
                  value={c.slot}
                  onChange={(e) => change("slot", Number(e.target.value))}
                >
                  {[1, 2, 3].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <p>
                Mengandalkan login tersimpan di game. Urutan tombol dapat
                berbeda antar-game.
              </p>
            </>
          )}
          {[
            ["limit", "Batas revive per jam", 60],
            ["attempts", "Batas relog", 10],
            ["freeze", "Restart bila layar diam (menit)", 120],
          ].map(([k, l, max]) => (
            <label key={k}>
              {l}
              <input
                type="number"
                min="1"
                max={max}
                value={c[k]}
                onChange={(e) => change(k, +e.target.value)}
              />
            </label>
          ))}
          <details>
            <summary>Deteksi font bitmap</summary>
            <p>
              Opsional. Pilih area 3×3 khusus dialog game ini. Minimal 5 piksel
              harus cocok.
            </p>
            <label>
              <input
                type="checkbox"
                checked={!!c.pixel}
                onChange={(e) =>
                  change(
                    "pixel",
                    e.target.checked
                      ? { x: 0, y: 0, rgb: "000000", signal: "revive" }
                      : null,
                  )
                }
              />{" "}
              Gunakan warna penanda
            </label>
            {c.pixel && (
              <>
                {["x", "y"].map((k) => (
                  <label key={k}>
                    {k.toUpperCase()}
                    <input
                      type="number"
                      min="0"
                      max="999"
                      value={c.pixel[k]}
                      onChange={(e) =>
                        change("pixel", { ...c.pixel, [k]: +e.target.value })
                      }
                    />
                  </label>
                ))}
                <label>
                  Warna RGB
                  <input
                    type="color"
                    value={"#" + c.pixel.rgb}
                    onChange={(e) =>
                      change("pixel", {
                        ...c.pixel,
                        rgb: e.target.value.slice(1),
                      })
                    }
                  />
                </label>
                <label>
                  Dialog
                  <select
                    value={c.pixel.signal}
                    onChange={(e) =>
                      change("pixel", { ...c.pixel, signal: e.target.value })
                    }
                  >
                    {["revive", "disconnect", "login"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </details>
          <label>
            Auto Pause
            <select
              value={preset}
              onChange={(e) => {
                const n = e.target.value;
                choose(n);
                const p = presets.find((p) => p.name === n);
                change(
                  "pause",
                  !n
                    ? null
                    : {
                        start_time: p?.start_time || "09:00",
                        minutes: p?.minutes || 30,
                        zone: p?.zone || "Asia/Jakarta",
                      },
                );
              }}
            >
              <option value="">Tidak</option>
              {presets.map((p) => (
                <option key={p.name} value={p.name}>
                  MT {p.name} {p.start_time} · {p.zone}
                </option>
              ))}
              <option value="custom">Atur sendiri</option>
            </select>
          </label>
          {c.pause && (
            <WindowFields
              key={preset}
              p={c.pause}
              change={(v) => change("pause", v)}
            />
          )}
        </>
      )}
    </fieldset>
  );
}
export function Afk({ state: s, id, api, tell }) {
  const [cfg, set] = useState(null);
  const ref = React.useRef();
  const apply = async (c) => {
    try {
      const r = await api(`sessions/${id}/afk`, c);
      set(r.config);
      tell("Pengaturan AFK disimpan");
    } catch (e) {
      tell(e.message);
    }
  };
  return (
    <>
      <button
        onClick={() => {
          set(s?.config || normal);
          ref.current.showModal();
        }}
      >
        AFK
      </button>
      <dialog ref={ref}>
        <h3>AFK Assistant</h3>
        <p role="status">
          {s?.ghostSince
            ? "Jeda · Hantu muncul"
            : s?.reason
              ? "Perlu perhatian: " + s.reason
              : !s?.config
                ? "Menunggu agen"
                : s.config.mode === "normal"
                  ? "Normal"
                  : !s.ready
                    ? "Menunggu agen"
                    : s.action === "pause"
                      ? "Jeda terjadwal"
                      : `Auto berjalan: ${s.config.mode === "relog" ? "Revive + Relog " + s.config.slot : s.config.mode} · ${s.action || "Mulai"}${s.config.pause ? " · MT " + s.config.pause.start_time + " " + s.config.pause.zone : ""}`}
        </p>
        <p>
          Revive {s?.revives || 0} · Relog {s?.relogs || 0} · Restart{" "}
          {s?.restartCount || 0}
        </p>
        <p>
          HP {s?.hp >= 0 ? s.hp + "%" : "—"} · MP{" "}
          {s?.mp >= 0 ? s.mp + "%" : "—"}
        </p>
        {cfg && <Options api={api} value={cfg} onChange={set} />}
        <button className="primary" onClick={() => apply(cfg)}>
          Simpan / Start Auto
        </button>
        <button onClick={() => apply({ ...s?.config, mode: "normal" })}>
          Stop Auto
        </button>
        <button onClick={() => ref.current.close()}>Tutup</button>
      </dialog>
    </>
  );
}
