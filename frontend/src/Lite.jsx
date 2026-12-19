import React, { useEffect, useRef, useState } from "react";
import { watch } from "./viewer";
import "./lite.css";
async function api(path, data) {
  const response = await fetch(
    "/api/" + path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {},
  );
  if (response.status === 401) {
    sessionStorage.setItem("afterLogin", location.pathname);
    location.assign("/login");
    throw Error("Masuk kembali");
  }
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Permintaan gagal");
  return result;
}
export default function Lite({ id }) {
  const screen = useRef(),
    rfb = useRef();
  const [run, start] = useState(0),
    [config, set] = useState(),
    [panel, show] = useState(true),
    [status, tell] = useState("Memuat sesi…"),
    [fps, rate] = useState(0),
    [ping, ms] = useState("—"),
    [touch, toggle] = useState(true),
    [busy, wait] = useState(false);
  useEffect(() => {
    let next = 0;
    function activity() {
      if (Date.now() < next) return;
      next = Date.now() + 3600000;
      api("activity", {}).catch(() => {
        next = Date.now() + 60000;
      });
    }
    window.addEventListener("pointerdown", activity);
    return () => window.removeEventListener("pointerdown", activity);
  }, []);
  const route = "sessions/" + id + "/";
  useEffect(() => {
    api(route + "status")
      .then((r) => {
        set(r.config);
        tell("Siap");
      })
      .catch((e) => tell(e.message));
  }, [id]);
  useEffect(() => {
    if (!run) return;
    const meter = setInterval(async () => {
      if (document.hidden) return;
      const t = performance.now();
      try {
        await api("ping");
        ms(Math.round(performance.now() - t));
      } catch {
        ms("—");
      }
    }, 5000);
    const end = watch({
      id,
      screen,
      rfb,
      api,
      status: tell,
      rate,
      clear() {},
      tune(r) {
        r.scaleViewport = true;
        r.qualityLevel = 3;
        r.compressionLevel = 9;
      },
    });
    return () => {
      clearInterval(meter);
      end();
    };
  }, [run, id]);
  async function action(fn) {
    if (busy) return;
    wait(true);
    try {
      await fn();
    } catch (e) {
      tell(e.message);
    } finally {
      wait(false);
    }
  }
  function session(kind) {
    if (
      confirm(
        kind === "stop"
          ? "Hentikan sesi termasuk AFK?"
          : "Mulai ulang emulator?",
      )
    )
      action(async () => {
        await api("session", { id, action: kind });
        if (kind === "stop") location.assign("/emulators");
        else start((n) => n + 1);
      });
  }
  return (
    <main className="lite">
      <header>
        <a href="/emulators">‹ Sesi</a> · {status} · Portal {ping} ms · {fps}{" "}
        FPS
      </header>
      <div className="lcd" ref={screen} />
      {panel && config && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            action(async () => {
              const [mode, slot] = f.get("mode").split(":");
              const result = await api(route + "afk", {
                ...config,
                mode,
                slot: +slot || 1,
                pause: f.has("pause")
                  ? {
                      start_time: f.get("time"),
                      minutes: +f.get("minutes"),
                      zone: config.pause?.zone || "Asia/Jakarta",
                    }
                  : null,
              });
              set(result.config);
              show(false);
              if (!run) start(1);
              else tell("Auto tersimpan");
            });
          }}
        >
          <small>ZETA VNC / MODE RINGAN</small>
          <h2>Pengaturan bermain</h2>
          <label>
            Fitur
            <select
              name="mode"
              defaultValue={
                config.mode === "relog" ? "relog:" + config.slot : config.mode
              }
            >
              <option value="normal">Normal</option>
              <option value="kill">Kill</option>
              <option value="revive">Revive</option>
              {[1, 2, 3].map((i) => (
                <option key={i} value={"relog:" + i}>
                  Revive + Relog {i}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              name="pause"
              type="checkbox"
              defaultChecked={!!config.pause}
            />{" "}
            Auto Pause · {config.pause?.zone || "Asia/Jakarta"}
          </label>
          <label>
            Mulai{" "}
            <input
              type="time"
              name="time"
              required
              defaultValue={config.pause?.start_time || "00:00"}
            />
          </label>
          <label>
            Menit{" "}
            <input
              name="minutes"
              type="number"
              min="1"
              max="1439"
              required
              defaultValue={config.pause?.minutes || 15}
            />
          </label>
          <button type="reset">Reset</button>{" "}
          <button disabled={busy}>{run ? "Simpan" : "Start"}</button>
        </form>
      )}
      {run > 0 && (
        <nav>
          <button onClick={() => show(!panel)}>Auto</button>
          <button disabled={busy} onClick={() => session("restart")}>
            Restart
          </button>
          <button disabled={busy} onClick={() => session("stop")}>
            Stop
          </button>
          <button
            onClick={() => {
              const text = prompt("Ketik teks");
              if (text) action(() => api(route + "type", { text }));
            }}
          >
            Keyboard
          </button>
          <button onClick={() => toggle(!touch)}>
            {touch ? "Layar" : "Tombol"}
          </button>
        </nav>
      )}
      {run > 0 && touch && !panel && (
        <div className="keys">
          {["2", "4", "5", "6", "8", "0", "*", "#"].map((k) => (
            <button
              key={k}
              onClick={() => rfb.current?.sendKey(k.charCodeAt(0))}
            >
              {k}
            </button>
          ))}
        </div>
      )}
      <footer>
        {id.slice(0, 8)} | {config?.mode || "—"} | v1
      </footer>
    </main>
  );
}
