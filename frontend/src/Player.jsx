import { Afk } from "./Afk";
import { KeyboardInput, sendChar, TextEntry } from "./TextEntry";
import { touch } from "./touch";
import { inputState } from "./controls";
import React, { useEffect, useState, useRef } from "react";
import RFB from "@novnc/novnc";
import {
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
  close,
  api,
  tell,
  initial,
  globalPresets,
  persistControls = true,
}) {
  const [config, set] = useState(
      initial || globalPresets.find((g) => g.is_default)?.config || preset(0),
    ),
    [selected, select] = useState(0),
    [editing, edit] = useState(false),
    [show, toggle] = useState(true),
    [fit, scale] = useState(true),
    [zoom, setZoom] = useState(1),
    [typing, type] = useState(false),
    [status, statusSet] = useState("Menghubungkan…"),
    [pos, move] = useState({ right: 6, bottom: 6 });
  const screen = useRef(),
    rfb = useRef(),
    drag = useRef(),
    pending = useRef(Promise.resolve()),
    timer = useRef(),
    last = useRef(),
    inputs = useRef(
      inputState((code, down) => rfb.current?.sendKey(keys[code], code, down)),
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
  useEffect(() => {
    const r = (rfb.current = new RFB(
      screen.current,
      `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/vnc/${p.id}`,
      { wsProtocols: ["binary"], credentials: { password: p.password } },
    ));
    r.scaleViewport = true;
    r.addEventListener("connect", () => statusSet("Online"));
    r.addEventListener("disconnect", () => {
      inputs.clear();
      statusSet("Terputus");
    });
    window.addEventListener("blur", inputs.clear);
    document.addEventListener("visibilitychange", inputs.clear);
    return () => {
      inputs.clear();
      window.removeEventListener("blur", inputs.clear);
      document.removeEventListener("visibilitychange", inputs.clear);
      flush();
      r.disconnect();
    };
  }, []);
  const pref = "touch:" + p.accountKey;
  const [track, setTrack] = useState(
    () => localStorage.getItem(pref) === "track",
  );
  useEffect(() => touch(screen.current, track), [track]);
  const [agent, setAgent] = useState(null);
  useEffect(() => {
    let timer,
      done = false,
      focus = false;
    async function poll() {
      try {
        const state = await api(`sessions/${p.id}/status`);
        if (done) return;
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
      select(i);
      return;
    }
    inputs.update(e.pointerId, [config.buttons[i].code]);
  }
  function slide(e, i) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (editing) {
      const box = e.currentTarget.parentElement.getBoundingClientRect();
      patch(
        {
          x: Math.max(
            5,
            Math.min(95, (100 * (e.clientX - box.left)) / box.width),
          ),
          y: Math.max(
            8,
            Math.min(92, (100 * (e.clientY - box.top)) / box.height),
          ),
        },
        false,
      );
      return;
    }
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
    if (editing) change(config);
  }
  return (
    <div className="player">
      <div className="row">
        <span>{status}</span>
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
            rfb.current.scaleViewport = !fit;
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
            edit(!editing);
            toggle(true);
          }}
        >
          <Settings />
        </button>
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
          title="Perbesar"
          disabled={zoom >= 3}
          onClick={() => setZoom(zoom + 0.25)}
        >
          <ZoomIn />
        </button>
        <button
          title="Perkecil"
          disabled={zoom <= 1}
          onClick={() => setZoom(zoom - 0.25)}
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
        <Afk state={agent} id={p.id} api={api} tell={tell} />
        <TextEntry
          send={async (text, enter) => {
            for (const c of text) {
              sendChar(rfb.current, c);
              await new Promise((r) => setTimeout(r, 22));
            }
            if (enter) sendChar(rfb.current, "Enter");
          }}
        />
        <button title="Putus koneksi" onClick={close}>
          <Power />
        </button>
      </div>
      {typing && <KeyboardInput rfb={rfb} />}
      <div className="viewport">
        <div
          className="screen"
          ref={screen}
          style={{ width: zoom * 100 + "%", height: zoom * 100 + "%" }}
        />
      </div>
      {show && (
        <div className="pad">
          {config.buttons.map((v, i) => (
            <button
              className={editing && selected === i ? "selected" : ""}
              key={i}
              style={{
                left: v.x + "%",
                top: v.y + "%",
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
              onChange={(e) => (rfb.current.qualityLevel = +e.target.value)}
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
      <button
        className="float primary"
        style={pos}
        aria-label="Gamepad"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = [e.clientX, e.clientY];
        }}
        onPointerMove={(e) => {
          if (
            e.currentTarget.hasPointerCapture(e.pointerId) &&
            Math.hypot(
              e.clientX - drag.current[0],
              e.clientY - drag.current[1],
            ) > 5
          )
            move({
              right: Math.max(0, innerWidth - e.clientX - 25),
              bottom: Math.max(0, innerHeight - e.clientY - 25),
            });
        }}
        onClick={(e) => {
          if (
            !e.detail ||
            Math.hypot(
              e.clientX - drag.current[0],
              e.clientY - drag.current[1],
            ) < 6
          ) {
            inputs.clear();
            edit(false);
            toggle(!show);
          }
        }}
      >
        <Plus />
      </button>
    </div>
  );
}
