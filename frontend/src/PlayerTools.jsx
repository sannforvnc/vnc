import React, { useState, useEffect, useRef } from "react";
export function Recorder({ screen, tell }) {
  const recorder = useRef(),
    [on, set] = useState(false);
  useEffect(
    () => () => {
      if (recorder.current?.state === "recording") recorder.current.stop();
    },
    [],
  );
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream)
    return null;
  return (
    <button
      onClick={() => {
        if (on) {
          recorder.current.stop();
          return;
        }
        let stream;
        try {
          stream = screen.current.querySelector("canvas").captureStream(20);
          const rec = (recorder.current = new MediaRecorder(stream)),
            chunks = [];
          rec.ondataavailable = (e) => chunks.push(e.data);
          const timer = setTimeout(() => {
            if (rec.state === "recording") rec.stop();
          }, 30000);
          rec.onstop = () => {
            clearTimeout(timer);
            stream.getTracks().forEach((t) => t.stop());
            set(false);
            const link = document.createElement("a");
            link.href = URL.createObjectURL(
              new Blob(chunks, { type: rec.mimeType }),
            );
            link.download =
              "ZetaVNC." + (rec.mimeType.includes("mp4") ? "mp4" : "webm");
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 30000);
          };
          rec.start();
          set(true);
        } catch {
          stream?.getTracks().forEach((t) => t.stop());
          tell("Rekaman tidak tersedia");
        }
      }}
    >
      {on ? "Stop rekam" : "Rekam 30 dtk"}
    </button>
  );
}
export function LayoutCode({ config, change, keys, tell }) {
  const [code, set] = useState("");
  return (
    <>
      <button
        onClick={async () => {
          const raw = btoa(
            String.fromCharCode(
              ...new TextEncoder().encode(JSON.stringify(config)),
            ),
          );
          set(raw);
          try {
            await navigator.clipboard.writeText(raw);
            tell("Kode disalin");
          } catch {
            tell("Salin kode tata letak");
          }
        }}
      >
        Salin kode
      </button>
      <input
        placeholder="Kode tata letak"
        aria-label="Kode tata letak"
        maxLength={24000}
        value={code}
        onChange={(e) => set(e.target.value)}
      />
      <button
        onClick={() => {
          try {
            const c = JSON.parse(
                new TextDecoder().decode(
                  Uint8Array.from(atob(code), (c) => c.charCodeAt(0)),
                ),
              ),
              range = (v, l, h) => Number.isFinite(v) && v >= l && v <= h;
            if (
              !Number.isInteger(c.sensitivity) ||
              !range(c.sensitivity, 4, 50) ||
              !Array.isArray(c.buttons) ||
              !range(c.buttons.length, 1, 40)
            )
              throw Error();
            const buttons = c.buttons.map(
              ({ label, code, x, y, size, opacity, color, round }) => {
                if (
                  typeof label !== "string" ||
                  !label.trim() ||
                  label.length > 24 ||
                  typeof code !== "string" ||
                  !Object.hasOwn(keys, code) ||
                  !range(x, 0, 100) ||
                  !range(y, 0, 100) ||
                  !Number.isInteger(size) ||
                  !range(size, 32, 140) ||
                  !range(opacity, 0.1, 1) ||
                  typeof color !== "string" ||
                  !/^#[a-f0-9]{6}$/i.test(color) ||
                  typeof round !== "boolean"
                )
                  throw Error();
                return { label, code, x, y, size, opacity, color, round };
              },
            );
            change({ buttons, sensitivity: c.sensitivity });
            set("");
          } catch {
            tell("Kode tata letak tidak valid");
          }
        }}
      >
        Impor
      </button>
    </>
  );
}
export function Switcher({ sessions, current, open, choose, soon }) {
  const list = sessions.filter((s) => s.state === "Online" && !s.ended),
    i = list.findIndex((s) => s.id === current);
  const attention = (s) =>
    s.activity?.ghostSince
      ? "Hantu"
      : s.activity?.reason || (s.state === "Error" ? "Error" : "");
  return (
    <>
      <button onClick={() => open.current.showModal()}>
        Sesi{" "}
        {soon || sessions.some((s) => s.id !== current && attention(s))
          ? "●"
          : ""}
      </button>
      <dialog ref={open}>
        <h3>Ganti sesi</h3>
        {list.length > 1 &&
          [-1, 1].map((d) => (
            <button
              key={d}
              onClick={() => choose(list[(i + d + list.length) % list.length])}
            >
              {d < 0 ? "Sebelumnya" : "Berikutnya"}
            </button>
          ))}

        {soon && <p>Masa sewa hampir habis</p>}
        {sessions.map((s) => (
          <button
            className="session-choice"
            key={s.id}
            disabled={s.id === current || s.ended || s.state !== "Online"}
            onClick={() => choose(s)}
          >
            {s.name} · {attention(s) || s.state}
          </button>
        ))}
        <button onClick={() => open.current.close()}>Tutup</button>
      </dialog>
    </>
  );
}
