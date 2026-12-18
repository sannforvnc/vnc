import { grab } from "./drag";
import { Recorder, LayoutCode, Switcher } from "./PlayerTools";
import { GhostBanner, RouteRecorder } from "./Safety";
import { Afk } from "./Afk";
import { KeyboardInput, sendChar, TextEntry } from "./TextEntry";
import { touch } from "./touch";
import { inputState } from "./controls";
import React, { useEffect, useState, useRef } from "react";
import { watch, mobile } from "./viewer";
import {
  Gamepad2,
  MoreHorizontal,
  Square,
  Maximize,
  Camera,
  Settings,
  Plus,
  Power,
  Save,
  Keyboard,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import "./player.css";
const keys = {
  ArrowUp: 65362,
  ArrowDown: 65364,
  ArrowLeft: 65361,
  ArrowRight: 65363,
  Enter: 65293,
  Escape: 65307,
  F1: 65470,
  F2: 65471,
  Space: 32,
};
for (const c of "0123456789abcdefghijklmnopqrstuvwxyz")
  keys[/\d/.test(c) ? "Digit" + c : "Key" + c.toUpperCase()] = c.charCodeAt(0);
const presets = [
  "Nokia Classic",
  "Nokia Landscape",
  "RPG Control",
  "Adventure Control",
  "Action Control",
  "Racing Control",
  "Custom Control",
];
function button(label, code, x, y) {
  return {
    label,
    code,
    x,
    y,
    size: 45,
    opacity: 0.83,
    color: "#2f55b3",
    round: true,
  };
}
function preset(i) {
  const buttons = [
    button("↑", "ArrowUp", 19, 14),
    button("←", "ArrowLeft", 7, 35),
    button("→", "ArrowRight", 31, 35),
    button("↓", "ArrowDown", 19, 56),
    button("OK", "Enter", 19, 35),
    button("L", "KeyQ", 8, 78),
    button("R", "KeyW", 30, 78),
    button("Back", "Escape", 46, 78),
    button("Menu", "Escape", 46, 56),
    button("Fire", "Enter", 46, 35),
  ];
  for (let j = 0; j < 10; j++)
    buttons.push(
      button(
        String(j),
        "Digit" + j,
        j ? 61 + ((j - 1) % 3) * 15 : 76,
        j ? 14 + Math.floor((j - 1) / 3) * 21 : 77,
      ),
    );
  if (i > 1)
    buttons.push(
      button(
        ["", "", "BAG", "MAP", "HIT", "GAS", "INV"][i],
        "Digit" + i,
        46,
        14,
      ),
    );
  if (i === 1) buttons.forEach((b) => (b.x = 100 - b.x));
  return { buttons, sensitivity: 18 };
}
export default function Player({
  player: p,
  sessions = [],
  switchTo,
  soon,
  close,
  stopSession,
  api,
  tell,
  initial,
  globalPresets,
  persistControls = true,
}) {
  const prefix = `zeta:${p.accountKey}:${p.game}:`,
    sessionKey = "view:" + p.accountKey + ":" + p.id;
  const orientation = () =>
    window.screen.orientation?.type?.split("-")[0] ||
    (innerWidth > innerHeight ? "landscape" : "portrait");
  const [overlays, visible] = useState(true);
  const [side, rotate] = useState(orientation),
    [locked, lock] = useState(localStorage.getItem(prefix + "lock") === "true"),
    [snap, grid] = useState(false),
    [auto, hide] = useState(false),
    [bar, display] = useState(true),
    [more, expand] = useState(false),
    [rightHold, setRightHold] = useState(false),
    [pad, keypad] = useState(false),
    [hand, handed] = useState(
      () => localStorage.getItem(prefix + "hand") || "center",
    ),
    [vibrate, buzz] = useState(false),
    [quality, qualitySet] = useState(() => (mobile() ? 0 : 1)),
    [ping, latency] = useState(),
    [fps, rate] = useState(0);
  const sheet = useRef(),
    idle = useRef(),
    start = useRef(),
    rec = useRef(),
    changing = useRef(false),
    prefs = JSON.parse(sessionStorage.getItem(sessionKey) || "{}");
  const readLayout = (side) =>
    JSON.parse(localStorage.getItem(prefix + side) || "null");
  const [config, set] = useState(
      readLayout(side)?.config ||
        initial ||
        globalPresets.find((g) => g.is_default)?.config ||
        preset(0),
    ),
    [selected, select] = useState(0),
    [editing, edit] = useState(false),
    [show, toggle] = useState(true),
    [fit, scale] = useState(prefs.fit ?? true),
    [zoom, setZoom] = useState(prefs.zoom || 1),
    [typing, type] = useState(prefs.typing || false),
    [status, statusSet] = useState("Menghubungkan…"),
    [pos, move] = useState(readLayout(side)?.pos || { x: 94, y: 97 });
  const screen = useRef(),
    rfb = useRef(),
    pending = useRef(Promise.resolve()),
    timer = useRef(),
    last = useRef(),
    inputs = useRef(
      inputState((code, down) => {
        if (down) rec.current?.(code);
        rfb.current?.sendKey(keys[code], code, down);
      }),
    ).current;
  const b = config.buttons[selected];
  function change(c) {
    set(c);
    if (!persistControls) return;
    last.current = c;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 250);
  }
  function flush() {
    clearTimeout(timer.current);
    const c = last.current;
    if (!c) return;
    last.current = null;
    pending.current = pending.current
      .catch(() => {})
      .then(() => api("control", { game: p.game, config: c }));
    pending.current.catch(() => tell("Kontrol gagal disimpan"));
  }
  function patch(o, save = true) {
    const c = {
      ...config,
      buttons: config.buttons.map((v, i) =>
        i === selected ? { ...v, ...o } : v,
      ),
    };
    if (save) change(c);
    else set(c);
  }
  const view = useRef({});
  view.current = { fit, quality };
  function tune(r) {
    if (!r) return;
    // The canvas uses our Pointer Events layer, including on reconnect.
    r._gestures.detach();
    r.scaleViewport = view.current.fit;
    r.clipViewport = !view.current.fit;
    r.qualityLevel = [3, 6, 9][view.current.quality];
    r.compressionLevel = [9, 5, 2][view.current.quality];
  }
  function resetFit() {
    setZoom(1);
    scale(true);
  }
  function reveal() {
    display(true);
    clearTimeout(idle.current);
    if (
      auto &&
      !more &&
      !editing &&
      !typing &&
      !document.querySelector("dialog[open]")
    )
      idle.current = setTimeout(() => display(false), 3000);
  }
  useEffect(() => {
    reveal();
    return () => clearTimeout(idle.current);
  }, [auto, more, editing, typing]);
  useEffect(() => {
    tune(rfb.current);
    sessionStorage.setItem(sessionKey, JSON.stringify({ fit, zoom, typing }));
  }, [fit, zoom, typing, quality]);
  useEffect(() => {
    const flip = () => {
      const next = orientation();
      if (next === side) return;
      inputs.clear();
      flush();
      rotate(next);
      select(0);
      set(readLayout(next)?.config || initial || preset(0));
      move(readLayout(next)?.pos || { x: 94, y: 97 });
      resetFit();
    };
    window.addEventListener("resize", flip);
    window.screen.orientation?.addEventListener("change", flip);
    return () => {
      window.removeEventListener("resize", flip);
      window.screen.orientation?.removeEventListener("change", flip);
    };
  }, [side]);
  useEffect(() => {
    if (!b) return;
    localStorage.setItem(prefix + side, JSON.stringify({ config, pos }));
    localStorage.setItem(prefix + "lock", locked);
  }, [config, pos, side, locked]);
  async function choose(target) {
    if (changing.current || target.id === p.id) return;
    changing.current = true;
    sheet.current.close();
    inputs.clear();
    flush();
    statusSet("Beralih…");
    const r = rfb.current;
    const done = new Promise((resolve) => {
      if (!r) return resolve();
      r.addEventListener("disconnect", resolve, { once: true });
      setTimeout(resolve, 1200);
    });
    r?.disconnect();
    await done;
    switchTo({ ...target, accountKey: p.accountKey, password: undefined });
  }
  useEffect(() => {
    localStorage.setItem("lastSession:" + p.accountKey, p.id);
    const stop = watch({
      id: p.id,
      initial: p,
      api,
      screen,
      rfb,
      tune,
      status: statusSet,
      rate,
      changing,
      clear() {
        inputs.clear();
        visible(true);
        display(true);
      },
    });
    window.addEventListener("blur", inputs.clear);

    return () => {
      stop();
      inputs.clear();
      window.removeEventListener("blur", inputs.clear);

      flush();
      rfb.current?.disconnect();
      rfb.current = null;
      window.screen.orientation?.unlock?.();
    };
  }, []);
  const pref = "touch:" + p.accountKey;
  const [track, setTrack] = useState(
    () => localStorage.getItem(pref) === "track",
  );
  const anchor = useRef();
  React.useLayoutEffect(() => {
    if (!anchor.current) return;
    const { x, y, ratio, dx, dy } = anchor.current;
    const vp = screen.current.parentElement;
    vp.scrollTo((x * zoom) / ratio - dx, (y * zoom) / ratio - dy);
    anchor.current = null;
  }, [zoom]);
  useEffect(
    () =>
      touch(screen.current, rfb, {
        trackpad: track,
        rightHold,
        vibrate,
        zoom: (z, from, to) => {
          const vp = screen.current.parentElement;
          const rect = vp.getBoundingClientRect();
          const ratio = screen.current.offsetWidth / vp.clientWidth;
          const next = Math.max(1, Math.min(3, ratio * z));
          if (Math.abs(next - ratio) < 0.005) {
            vp.scrollBy(from.x - to.x, from.y - to.y);
            return;
          }
          anchor.current = {
            x: vp.scrollLeft + from.x - rect.left,
            y: vp.scrollTop + from.y - rect.top,
            ratio,
            dx: to.x - rect.left,
            dy: to.y - rect.top,
          };
          scale(true);
          setZoom(next);
        },
        fit: () => {
          setZoom(1);
          scale((v) => !v);
        },
        overlay: () => {
          inputs.clear();
          visible((v) => !v);
          display(true);
          edit(false);
          type(false);
        },
      }),
    [track, rightHold, vibrate],
  );
  const [agent, setAgent] = useState(null);
  useEffect(() => {
    let timer,
      done = false,
      focus = false;
    async function poll() {
      try {
        const t = performance.now();
        const state = await api(`sessions/${p.id}/status`);
        if (done) return;
        latency(Math.round(performance.now() - t));
        setAgent(state);
        if (state.focus !== undefined && focus !== state.focus) {
          focus = state.focus;
          type(focus);
        }
      } catch {}
      if (!done) timer = setTimeout(poll, 1000);
    }
    poll();
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, []);
  function down(e, i) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (editing) {
      if (!e.isPrimary) return;
      select(i);
      grab(e, locked, snap, (point) =>
        change({
          ...config,
          buttons: config.buttons.map((v, j) =>
            i === j ? { ...v, ...point } : v,
          ),
        }),
      );
      return;
    }
    if (vibrate) navigator.vibrate?.(12);
    inputs.update(e.pointerId, [config.buttons[i].code]);
  }
  function slide(e, i) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (editing) return;
    if (i > 4) return;
    const x = e.clientX - rect.left - rect.width / 2,
      y = e.clientY - rect.top - rect.height / 2,
      t = config.sensitivity;
    const list = [];
    if (Math.abs(x) > t) list.push(x < 0 ? "ArrowLeft" : "ArrowRight");
    if (Math.abs(y) > t) list.push(y < 0 ? "ArrowUp" : "ArrowDown");
    const mapped = list.map(
      (code) =>
        config.buttons.find(
          (v) =>
            v.label ===
            { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓" }[
              code
            ],
        )?.code || code,
    );
    inputs.update(
      e.pointerId,
      mapped.length ? mapped : [config.buttons[i].code],
    );
  }
  function release(e) {
    inputs.update(e.pointerId, []);
  }
  return (
    <div
      className="player"
      data-hand={hand}
      data-overlays={overlays}
      onPointerDownCapture={(e) => {
        if (bar) reveal();
        start.current =
          !e.isPrimary ||
          e.target.closest(".pad,.float,.editor,button,.tools,.more-tools")
            ? null
            : [e.clientX, e.clientY];
      }}
      onPointerUpCapture={(e) => {
        if (!start.current) return;
        const [x, y] = start.current;
        if (
          ((x < 16 && e.clientX - x > 70) ||
            (x > innerWidth - 16 && x - e.clientX > 70)) &&
          Math.abs(e.clientY - y) < 45
        )
          sheet.current.showModal();
        if (y < 24 && e.clientY - y > 50) {
          visible(true);
          reveal();
        }
      }}
    >
      {!bar && (
        <button className="reveal" onClick={reveal}>
          ⌄
        </button>
      )}
      <div className="row tools" data-open={bar} onScroll={reveal}>
        <div className="connection">
          <span>{status}</span>{" "}
          <span title="Waktu respons portal">
            {ping ?? "–"} ms · {fps} FPS
          </span>
        </div>
        <button
          title="Keyboard"
          onClick={() => {
            const field = document.querySelector(".player .typing");
            if (field && document.activeElement !== field)
              field.focus({ preventScroll: true });
            else type(!typing);
          }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <Keyboard />
        </button>

        <button
          title="Gamepad"
          aria-pressed={show && !pad && !typing}
          onClick={flipPad}
        >
          <Gamepad2 />
        </button>
        <Switcher {...{ sessions, soon, choose }} current={p.id} open={sheet} />
        <button
          title="Stop"
          className="stop-session"
          onClick={() => {
            if (
              confirm(
                "Hentikan sesi termasuk AFK? Untuk keluar saja pilih Lainnya → Putus koneksi.",
              )
            )
              stopSession();
          }}
        >
          <Square />
        </button>
        <button
          title="Lainnya"
          aria-expanded={more}
          onClick={() => expand(!more)}
        >
          <MoreHorizontal />
        </button>
      </div>
      <div
        className="row more-tools"
        hidden={!more}
        onClick={(e) => {
          if (
            e.target.closest("button") &&
            !e.target.closest("dialog") &&
            !e.currentTarget.querySelector("dialog[open]")
          )
            expand(false);
        }}
      >
        <button
          onClick={() => {
            keypad(!pad);
            toggle(pad);
            type(false);
            edit(false);
          }}
        >
          Keypad J2ME
        </button>
        <button
          title="Layar penuh"
          onClick={() =>
            document.fullscreenElement
              ? document.exitFullscreen()
              : document.querySelector(".player").requestFullscreen()
          }
        >
          <Maximize />
        </button>
        <button
          onClick={() => {
            setZoom(1);

            scale(!fit);
          }}
        >
          {fit ? "1:1" : "Fit"}
        </button>
        <button
          title="Screenshot"
          onClick={() => {
            const a = document.createElement("a");
            a.download = "ZetaVNC.png";
            a.href = screen.current.querySelector("canvas").toDataURL();
            a.click();
          }}
        >
          <Camera />
        </button>
        <button
          title="Kontrol"
          onClick={() => {
            inputs.clear();
            keypad(false);
            type(false);
            edit(!editing);
            toggle(true);
          }}
        >
          <Settings />
        </button>
        <button
          title="Perbesar"
          disabled={zoom >= 3}
          onClick={() => {
            scale(true);
            setZoom(Math.min(3, zoom + 0.25));
          }}
        >
          <ZoomIn />
        </button>
        <button
          title="Perkecil"
          disabled={zoom <= 1}
          onClick={() => setZoom(Math.max(1, zoom - 0.25))}
        >
          <ZoomOut />
        </button>
        <button
          title="Mode sentuh"
          onClick={() => {
            localStorage.setItem(pref, track ? "direct" : "track");
            setTrack(!track);
          }}
        >
          {track ? "Trackpad" : "Sentuh langsung"}
        </button>
        <button
          aria-pressed={rightHold}
          onClick={() => setRightHold(!rightHold)}
        >
          Tahan: {rightHold ? "klik kanan" : "normal"}
        </button>
        <Afk state={agent} id={p.id} api={api} tell={tell} />
        <TextEntry
          send={async (text, enter) => {
            const client = rfb.current;
            for (const c of text) {
              if (!client || rfb.current !== client) throw Error();
              sendChar(client, c);
              await new Promise((r) => setTimeout(r, 22));
            }
            if (enter && client && rfb.current === client)
              sendChar(client, "Enter");
          }}
        />
        <RouteRecorder
          recorder={rec}
          api={api}
          id={p.id}
          state={agent}
          tell={tell}
        />
        <Recorder screen={screen} tell={tell} />
        <button onClick={() => hide(!auto)}>
          Auto-sembunyi {auto ? "aktif" : "mati"}
        </button>
        <button onClick={() => buzz(!vibrate)}>
          Getar {vibrate ? "aktif" : "mati"}
        </button>
        <select
          aria-label="Kualitas VNC"
          value={quality}
          onChange={(e) => qualitySet(+e.target.value)}
        >
          {["Hemat data", "Normal", "Tajam"].map((l, i) => (
            <option key={l} value={i}>
              {l}
            </option>
          ))}
        </select>
        {window.screen.orientation?.lock && (
          <button
            onClick={async () => {
              try {
                if (!document.fullscreenElement)
                  await document.querySelector(".player").requestFullscreen();
                await window.screen.orientation.lock(side);
              } catch {
                tell("Kunci orientasi tidak tersedia");
              }
            }}
          >
            Kunci orientasi
          </button>
        )}
        <button title="Putus koneksi" onClick={close}>
          <Power /> Putus koneksi
        </button>
      </div>
      <GhostBanner
        id={p.id}
        api={api}
        state={agent}
        tell={tell}
        open={() => {
          type(true);
          toggle(false);
        }}
      />
      {typing && <KeyboardInput rfb={rfb} />}
      <div className="viewport">
        <i className="tap-mark" aria-hidden="true" />
        <div
          className="screen"
          ref={screen}
          style={{ width: zoom * 100 + "%", height: zoom * 100 + "%" }}
        />
      </div>
      {pad && !typing && (
        <div className="keygrid">
          {[
            "1",
            "2",
            "3",
            "4",
            "5",
            "6",
            "7",
            "8",
            "9",
            "*",
            "0",
            "#",
            "L",
            "↑",
            "R",
            "←",
            "OK",
            "→",
            "Back",
            "↓",
            "Fire",
          ].map((k, i) => (
            <button
              key={k}
              onClick={() => {
                if (vibrate) navigator.vibrate?.(12);
                const code =
                  [
                    "KeyQ",
                    "ArrowUp",
                    "KeyW",
                    "ArrowLeft",
                    "Enter",
                    "ArrowRight",
                    "Escape",
                    "ArrowDown",
                    "Enter",
                  ][i - 12] || "Digit" + k;
                rec.current?.(code);
                rfb.current?.sendKey(keys[code] ?? k.charCodeAt(), code);
              }}
            >
              {k}
            </button>
          ))}
        </div>
      )}
      {show && !pad && (
        <div className="pad">
          {config.buttons.map((v, i) => (
            <button
              className={editing && selected === i ? "selected" : ""}
              key={i}
              style={{
                left: `clamp(${Math.max(24, v.size / 2)}px, ${v.x}%, 100% - ${Math.max(24, v.size / 2)}px)`,
                top: `clamp(${Math.max(24, v.size / 2)}px, ${v.y}%, 100% - ${Math.max(24, v.size / 2)}px)`,
                width: v.size,
                height: v.size,
                borderRadius: v.round ? "50%" : 8,
                opacity: v.opacity,
                background: v.color,
              }}
              onPointerDown={(e) => down(e, i)}
              onPointerMove={(e) => slide(e, i)}
              onPointerUp={release}
              onLostPointerCapture={release}
              onPointerCancel={release}
              onContextMenu={(e) => e.preventDefault()}
            >
              {v.label}
            </button>
          ))}
        </div>
      )}
      {editing && (
        <article className="editor">
          <button aria-pressed={locked} onClick={() => lock(!locked)}>
            Kunci tata letak {locked ? "aktif" : "mati"}
          </button>
          <button onClick={() => grid(!snap)}>
            Grid {snap ? "aktif" : "mati"}
          </button>
          <button
            onClick={() => {
              select(0);
              change(preset(0));
              move({ x: 94, y: 97 });
              handed("center");
              localStorage.removeItem(prefix + "hand");
            }}
          >
            Reset posisi
          </button>
          <select
            aria-label="Gaya bermain"
            value={hand}
            onChange={(e) => {
              handed(e.target.value);
              localStorage.setItem(prefix + "hand", e.target.value);
            }}
          >
            <option value="center">Dua tangan</option>
            <option value="left">Satu tangan kiri</option>
            <option value="right">Satu tangan kanan</option>
          </select>
          <LayoutCode
            config={config}
            keys={keys}
            tell={tell}
            change={(c) => {
              select(0);
              change(c);
            }}
          />
          <select
            onChange={(e) => {
              select(0);
              change(
                e.target.value.startsWith("g")
                  ? globalPresets.find((g) => "g" + g.id === e.target.value)
                      .config
                  : preset(+e.target.value),
              );
            }}
            defaultValue=""
          >
            <option disabled value="">
              Pilih preset
            </option>
            {globalPresets.map((g) => (
              <option key={"g" + g.id} value={"g" + g.id}>
                {g.name}
              </option>
            ))}
            {presets.map((v, i) => (
              <option key={i} value={i}>
                {v}
              </option>
            ))}
          </select>
          <button
            disabled={config.buttons.length >= 40}
            onClick={() => {
              select(config.buttons.length);
              change({
                ...config,
                buttons: [
                  ...config.buttons,
                  {
                    ...button("Inventory", "KeyI", 60, 83),
                    size: 54,
                    round: false,
                  },
                ],
              });
            }}
          >
            + Tombol
          </button>
          <button
            disabled={config.buttons.length <= 1}
            onClick={() => {
              select(0);
              change({
                ...config,
                buttons: config.buttons.filter((_, i) => i !== selected),
              });
            }}
          >
            Hapus
          </button>
          <input
            aria-label="Label"
            maxLength={24}
            value={b.label}
            onChange={(e) => patch({ label: e.target.value }, false)}
            onBlur={() => patch({ label: b.label.trim() || "OK" })}
          />
          <select
            value={b.code}
            onChange={(e) => patch({ code: e.target.value })}
          >
            {Object.keys(keys).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <input
            type="color"
            value={b.color}
            onChange={(e) => patch({ color: e.target.value })}
          />
          <label>
            Bulat{" "}
            <input
              type="checkbox"
              checked={b.round}
              onChange={() => patch({ round: !b.round })}
            />
          </label>
          <label>
            Ukuran
            <input
              type="range"
              min="32"
              max="110"
              value={b.size}
              onChange={(e) => patch({ size: +e.target.value })}
            />
          </label>
          <label>
            Opasitas
            <input
              type="range"
              min=".1"
              max="1"
              step=".05"
              value={b.opacity}
              onChange={(e) => patch({ opacity: +e.target.value })}
            />
          </label>
          <label>
            Sensitivitas
            <input
              type="range"
              min="4"
              max="50"
              value={config.sensitivity}
              onChange={(e) =>
                change({ ...config, sensitivity: +e.target.value })
              }
            />
          </label>
          <label>
            Kualitas
            <input
              type="range"
              min="0"
              max="9"
              onChange={(e) => {
                if (rfb.current) rfb.current.qualityLevel = +e.target.value;
              }}
            />
          </label>
          <p>
            Untuk pindah ke RealVNC Viewer, tutup tampilan web dan pilih RealVNC
            Viewer pada sesi ini.
          </p>
          <button
            onClick={() => {
              change(config);
              edit(false);
            }}
          >
            <Save />
            Selesai
          </button>
        </article>
      )}
      <div className="safe-drag">
        <button
          className="float primary"
          style={{
            left: `clamp(24px, ${pos.x}%, 100% - 24px)`,
            top: `clamp(24px, ${pos.y}%, 100% - 24px)`,
          }}
          aria-label="Gamepad mengambang"
          onPointerDown={(e) => grab(e, locked, snap, move, flipPad)}
          onClick={(e) => {
            if (!e.detail) flipPad();
          }}
        >
          <Plus />
        </button>
      </div>
    </div>
  );
  function flipPad() {
    inputs.clear();
    edit(false);
    keypad(false);
    toggle(typing || !show);
    type(false);
  }
}
