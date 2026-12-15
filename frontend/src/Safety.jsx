import React, { useRef, useState } from "react";
import { TextEntry } from "./TextEntry";
export function GhostBanner({ state, id, api, tell, open }) {
  if (!state?.ghostSince) return null;
  return (
    <section className="ghost" role="alert">
      <strong>
        {state.urgent ? "Perlu perhatian · " : ""}Hantu muncul, masukkan kode
      </strong>
      <button onClick={open}>Buka layar</button>
      <TextEntry
        label="Ketik dari panel"
        send={(text, enter) => api(`sessions/${id}/type`, { text, enter })}
      />
      <button
        disabled={!state.canResume}
        onClick={async () => {
          try {
            await api(`sessions/${id}/resume`, {});
            tell("Jeda hantu selesai");
          } catch (e) {
            tell(e.message);
          }
        }}
      >
        Lanjutkan
      </button>
    </section>
  );
}
export function RouteRecorder({ recorder, api, id, state, tell }) {
  const [record, set] = useState(false),
    [steps, save] = useState([]),
    [name, label] = useState(""),
    [zone, target] = useState("");
  const last = useRef(),
    dialog = useRef();
  React.useEffect(() => {
    if (
      record &&
      (state?.ghostSince || state?.focus || state?.config?.mode !== "normal")
    ) {
      recorder.current = null;
      set(false);
      save([]);
      tell("Rekaman dihentikan untuk melindungi isian");
    }
  }, [record, state?.ghostSince, state?.focus, state?.config?.mode]);
  const cfg = state?.config;
  if (!cfg) return null;
  function start() {
    save([]);
    set(true);
    dialog.current.close();
    last.current = performance.now();
    recorder.current = (code) => {
      const k =
        {
          ArrowUp: -1,
          ArrowDown: -2,
          ArrowLeft: -3,
          ArrowRight: -4,
          Enter: 53,
        }[code] ?? (/^Digit\d$/.test(code) ? code.charCodeAt(5) : null);
      if (k === null) return;
      const now = performance.now(),
        wait = Math.min(30000, Math.max(60, Math.round(now - last.current)));
      last.current = now;
      save((a) => (a.length < 100 ? [...a, { key: k, wait }] : a));
    };
  }
  async function apply() {
    try {
      const routes = [
        ...(cfg.routes || []).filter((r) => r.name !== name.trim()),
        { name: name.trim(), zone: zone.trim(), steps },
      ];
      await api(`sessions/${id}/afk`, { ...cfg, routes, route: name.trim() });
      dialog.current.close();
      tell("Rute tersimpan");
    } catch (e) {
      tell(e.message);
    }
  }
  return (
    <>
      <button
        className="route-record"
        onClick={() => {
          set(false);
          recorder.current = null;
          dialog.current.showModal();
        }}
      >
        {record ? `Stop rekam (${steps.length})` : "Rute"}
      </button>
      <dialog ref={dialog}>
        <h3>Rekam rute hunt</h3>
        <p>
          Gunakan tombol gamepad atau keypad dari titik acuan. Maksimal 100
          langkah, jeda 30 detik per langkah, 5 rute per sesi.
        </p>
        <button
          disabled={cfg.mode !== "normal" || !!state.ghostSince || state.focus}
          onClick={start}
        >
          Rekam di mode Normal
        </button>
        {steps.length > 0 && (
          <>
            <label>
              Nama rute
              <input
                maxLength={48}
                value={name}
                onChange={(e) => label(e.target.value)}
              />
            </label>
            <label>
              Teks peta tujuan
              <input
                maxLength={48}
                value={zone}
                onChange={(e) => target(e.target.value)}
              />
            </label>
            <button disabled={!name.trim() || !zone.trim()} onClick={apply}>
              Simpan {steps.length} langkah
            </button>
          </>
        )}
        <button onClick={() => dialog.current.close()}>Tutup</button>
      </dialog>
    </>
  );
}
export function RecoveryOptions({ c, change }) {
  return (
    <>
      <label>
        Perlu perhatian setelah (menit)
        <input
          type="number"
          min="1"
          max="60"
          value={c.attention ?? 3}
          onChange={(e) => change("attention", +e.target.value)}
        />
      </label>
      {["hp", "mp"].map((k, i) => {
        const rule = c[k];
        return (
          <details key={k}>
            <summary>
              Pemulihan {k.toUpperCase()} ·{" "}
              {rule ? `di bawah ${rule.threshold}%` : "Mati"}
            </summary>
            <p>
              Baca teks {k.toUpperCase()} sekarang/maksimum atau atur garis
              warna bar dari kiri.
            </p>
            <button
              type="button"
              onClick={() =>
                change(
                  k,
                  rule
                    ? null
                    : {
                        threshold: i ? 25 : 35,
                        key: i ? 50 : 49,
                        cooldown: 10,
                        limit: 30,
                        attempts: 3,
                      },
                )
              }
            >
              {rule ? "Matikan" : "Gunakan preset"}
            </button>
            {rule && (
              <>
                <label>
                  Tombol item
                  <select
                    value={rule.key}
                    onChange={(e) =>
                      change(k, { ...rule, key: +e.target.value })
                    }
                  >
                    {Array.from({ length: 10 }, (_, n) => (
                      <option key={n} value={48 + n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={!!rule.bar}
                    onChange={(e) =>
                      change(k, {
                        ...rule,
                        bar: e.target.checked
                          ? {
                              x: 0,
                              y: 0,
                              width: 100,
                              rgb: i ? "0088ff" : "ff0000",
                            }
                          : null,
                      })
                    }
                  />{" "}
                  Baca bar piksel
                </label>
                {rule.bar && (
                  <>
                    {["x", "y", "width"].map((f) => (
                      <label key={f}>
                        {f === "width" ? "Lebar" : f}
                        <input
                          type="number"
                          min={f === "width" ? 10 : 0}
                          max="999"
                          value={rule.bar[f]}
                          onChange={(e) =>
                            change(k, {
                              ...rule,
                              bar: { ...rule.bar, [f]: +e.target.value },
                            })
                          }
                        />
                      </label>
                    ))}
                    <label>
                      Warna isi
                      <input
                        type="color"
                        value={"#" + rule.bar.rgb}
                        onChange={(e) =>
                          change(k, {
                            ...rule,
                            bar: { ...rule.bar, rgb: e.target.value.slice(1) },
                          })
                        }
                      />
                    </label>
                  </>
                )}
                {[
                  ["threshold", "Ambang (%)", 100],
                  ["cooldown", "Jeda (detik)", 3600],
                  ["limit", "Batas per jam", 360],
                  ["attempts", "Batas percobaan", 10],
                ].map(([f, l, max]) => (
                  <label key={f}>
                    {l}
                    <input
                      type="number"
                      min="1"
                      max={max}
                      value={rule[f]}
                      onChange={(e) =>
                        change(k, { ...rule, [f]: +e.target.value })
                      }
                    />
                  </label>
                ))}
              </>
            )}
          </details>
        );
      })}
      {!!c.routes?.length && (
        <>
          <label>
            Rute setelah revive / relog
            <select
              value={c.route || ""}
              onChange={(e) => change("route", e.target.value || null)}
            >
              <option value="">Tidak</option>
              {c.routes.map((r) => (
                <option key={r.name}>{r.name}</option>
              ))}
            </select>
          </label>
          <label>
            Batas percobaan rute
            <input
              type="number"
              min="1"
              max="5"
              value={c.routeAttempts ?? 2}
              onChange={(e) => change("routeAttempts", +e.target.value)}
            />
          </label>
        </>
      )}
    </>
  );
}
