import React, { useEffect, useRef, useState } from "react";
const special = {
  Enter: 65293,
  Backspace: 65288,
  Tab: 65289,
  Delete: 65535,
  ArrowUp: 65362,
  ArrowDown: 65364,
  ArrowLeft: 65361,
  ArrowRight: 65363,
};
export function sendChar(r, c) {
  if (!r) return;
  const cp = c.codePointAt(0);
  if (special[c]) return r.sendKey(special[c], c);
  if (cp < 32) return;
  r.sendKey(cp < 128 ? cp : 0x01000000 + cp);
}
export function KeyboardInput({ rfb }) {
  const input = useRef(),
    echo = useRef([]),
    caret = useRef(0);
  const [hidden, mask] = useState(true),
    [preview, setPreview] = useState("");
  function emit(c) {
    sendChar(rfb.current, c);
    let pos = caret.current,
      chars = echo.current;
    if (c === "Enter" || c === "Tab") {
      chars.length = 0;
      pos = 0;
    } else if (c === "Backspace") {
      if (pos) chars.splice(--pos, 1);
    } else if (c === "Delete") chars.splice(pos, 1);
    else if (c === "ArrowLeft") pos = Math.max(0, pos - 1);
    else if (c === "ArrowRight") pos = Math.min(chars.length, pos + 1);
    else if (!special[c]) chars.splice(pos++, 0, c);
    if (chars.length > 200) {
      chars.shift();
      pos = Math.max(0, pos - 1);
    }
    caret.current = pos;
    setPreview(chars.join(""));
  }
  function clear() {
    echo.current = [];
    caret.current = 0;
    setPreview("");
    mask(true);
  }
  useEffect(() => {
    const el = input.current;
    let composing = false,
      committed = false;
    function reset() {
      el.value = "\u200b\u200b";
      el.setSelectionRange(1, 1);
    }
    function send(text) {
      for (const c of text) emit(c);
      reset();
    }
    function before(e) {
      if (composing || e.isComposing) return;
      const key = {
        deleteContentBackward: "Backspace",
        deleteContentForward: "Delete",
        insertLineBreak: "Enter",
        insertParagraph: "Enter",
      }[e.inputType];
      if (key && e.cancelable) {
        e.preventDefault();
        emit(key);
        reset();
      }
    }
    el.onbeforeinput = before;
    el.oninput = (e) => {
      if (composing || e.isComposing) return;
      if (committed) {
        reset();
        return;
      }
      if (e.inputType.startsWith("delete"))
        emit(e.inputType.endsWith("Forward") ? "Delete" : "Backspace");
      else send(e.data ?? el.value.replaceAll("\u200b", ""));
      reset();
    };
    el.oncompositionstart = () => {
      composing = true;
    };
    el.oncompositionend = (e) => {
      composing = false;
      committed = true;
      send(e.data || "");
      setTimeout(() => {
        committed = false;
      }, 0);
    };
    el.onkeydown = (e) => {
      if (!composing && !e.isComposing && e.keyCode !== 229 && special[e.key]) {
        e.preventDefault();
        emit(e.key);
        reset();
      }
    };
    window.addEventListener("blur", clear);
    reset();
    el.focus({ preventScroll: true });
    const box = el.closest(".player"),
      v = window.visualViewport;
    const resize = () => {
      box.style.height = (v?.height || innerHeight) + "px";
      box.style.top = (v?.offsetTop || 0) + "px";
    };
    resize();
    v?.addEventListener("resize", resize);
    v?.addEventListener("scroll", resize);
    return () => {
      window.removeEventListener("blur", clear);
      v?.removeEventListener("resize", resize);
      v?.removeEventListener("scroll", resize);
      box.style.height = box.style.top = "";
    };
  }, []);
  return (
    <section className="echo" onMouseDown={(e) => e.preventDefault()}>
      <div className="row">
        {Object.entries({
          Esc: 65307,
          Tab: 65289,
          Ctrl: 65507,
          Alt: 65513,
          "←": 65361,
          "↑": 65362,
          "↓": 65364,
          "→": 65363,
          ...Object.fromEntries(
            Array.from({ length: 12 }, (_, i) => ["F" + (i + 1), 65470 + i]),
          ),
        }).map(([label, k]) => (
          <button
            key={label}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              rfb.current?.sendKey(k, label, true);
            }}
            onLostPointerCapture={() => rfb.current?.sendKey(k, label, false)}
            onClick={(e) => {
              if (!e.detail) rfb.current?.sendKey(k, label);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="echo-line">
        <output onClick={() => input.current.focus()}>
          {(hidden ? "•".repeat([...preview].length) : preview) ||
            "Ketik di sini"}
        </output>
        <button onClick={() => mask(!hidden)}>
          {hidden ? "Lihat" : "Samarkan"}
        </button>
        <button onClick={() => emit("Backspace")}>Hapus</button>
        <button onClick={() => emit("Enter")}>Enter</button>
      </div>
      <textarea
        ref={input}
        className="typing"
        aria-label="Ketik ke emulator"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
      />
    </section>
  );
}
export function TextEntry({ send, label = "Ketik teks" }) {
  const dialog = useRef(),
    field = useRef();
  const [show, set] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  return (
    <>
      <button
        type="button"
        onClick={() => {
          dialog.current.showModal();
          field.current.focus();
        }}
      >
        {label}
      </button>
      <dialog
        ref={dialog}
        onClose={() => {
          field.current.value = "";
          set(false);
          fail("");
        }}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            wait(true);
            try {
              await send(
                field.current.value,
                e.currentTarget.elements.enter.checked,
              );
              dialog.current?.close();
            } catch {
              fail("Teks gagal dikirim. Periksa sesi.");
            } finally {
              wait(false);
            }
          }}
        >
          <label>
            Ketik teks
            <input
              ref={field}
              required
              maxLength={200}
              type={show ? "text" : "password"}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
            />
          </label>
          <label>
            <input type="checkbox" checked={show} onChange={() => set(!show)} />{" "}
            Tampilkan teks
          </label>
          <label>
            <input name="enter" type="checkbox" /> Tekan Enter sesudahnya
          </label>
          {error && <p role="alert">{error}</p>}
          <button
            type="button"
            disabled={busy}
            onClick={() => dialog.current.close()}
          >
            Batal
          </button>
          <button className="primary" disabled={busy}>
            Kirim
          </button>
        </form>
      </dialog>
    </>
  );
}
