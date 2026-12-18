// noVNC 1.7 handles mouse capture with a full-window div. Use its button
// and motion handlers directly so a second finger still reaches the canvas.
// Both handlers take CSS pixels; Display applies scale and clipping once.
export function touch(
  screen,
  rfb,
  { trackpad, rightHold, vibrate, zoom, fit, overlay },
) {
  const controller = new AbortController();
  const { signal } = controller;
  const fingers = new Map();
  let held,
    cursor,
    timer,
    frame,
    pair,
    multi = false,
    lastMargin;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const point = (e) => ({ x: e.clientX, y: e.clientY });
  function local(p, rect) {
    return {
      x: Math.max(0, Math.min(rect.width - 1, p.x - rect.left)),
      y: Math.max(0, Math.min(rect.height - 1, p.y - rect.top)),
    };
  }
  function button(mask) {
    held.mask = mask;
    held.viewer._handleMouseButton(cursor.x, cursor.y, mask);
  }
  function release() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    frame = null;
    if (held?.mask) button(0);
    held = null;
  }
  function reset() {
    release();
    fingers.clear();
    multi = false;
    pair = null;
    lastMargin = null;
  }
  function geometry() {
    const [a, b] = fingers.values();
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      d: Math.max(1, distance(a, b)),
    };
  }
  function feedback(p) {
    const mark = screen.parentElement.querySelector(".tap-mark");
    mark.style.transform = "translate(" + p.x + "px," + p.y + "px)";
    mark.animate([{ opacity: 1 }, { opacity: 0 }], 220);
    if (vibrate) navigator.vibrate?.(12);
  }
  function down(e) {
    if (e.pointerType === "mouse" || !rfb.current) return;
    e.preventDefault();
    screen.setPointerCapture(e.pointerId);
    const p = point(e);
    fingers.set(e.pointerId, p);
    if (fingers.size > 1) {
      release();
      multi = true;
      pair = fingers.size === 2 ? geometry() : null;
      if (fingers.size === 3) overlay();
      return;
    }
    const canvas = screen.querySelector("canvas");
    if (!canvas || e.target !== canvas) return;
    lastMargin = null;
    const rect = canvas.getBoundingClientRect();
    held = { viewer: rfb.current, canvas, start: p, previous: p };
    cursor = trackpad
      ? local(cursor || { x: rect.width / 2, y: rect.height / 2 }, {
          width: rect.width,
          height: rect.height,
          left: 0,
          top: 0,
        })
      : local(p, rect);
    if (!trackpad && !rightHold) button(1);
    else
      timer = setTimeout(
        () => button(rightHold ? 4 : 1),
        rightHold ? 550 : 400,
      );
    feedback(p);
    canvas.focus({ preventScroll: true });
  }
  function update() {
    frame = null;
    if (pair) {
      const next = geometry();
      zoom(next.d / pair.d, pair, next);
      pair = next;
    } else if (held) {
      const [p] = fingers.values();
      const rect = held.canvas.getBoundingClientRect();
      if (!held.moved && distance(p, held.start) > 5) {
        clearTimeout(timer);
        held.moved = true;
        if (!trackpad && !held.mask) button(1);
      }
      if (!held.moved) return;
      cursor = trackpad
        ? local(
            {
              x: cursor.x + p.x - held.previous.x + rect.left,
              y: cursor.y + p.y - held.previous.y + rect.top,
            },
            rect,
          )
        : local(p, rect);
      held.previous = p;
      held.viewer._handleMouseMove(cursor.x, cursor.y);
    }
  }
  function move(e) {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, point(e));
    frame ??= requestAnimationFrame(update);
  }
  function end(e) {
    if (!fingers.has(e.pointerId)) return;
    if (e.type !== "pointerup") return reset();
    const p = point(e);
    if (frame != null || distance(p, fingers.get(e.pointerId)) > 0) {
      cancelAnimationFrame(frame);
      fingers.set(e.pointerId, p);
      update();
    }
    if (held) {
      if (!held.mask && !held.moved) button(1);
      else if (!trackpad)
        cursor = local(p, held.canvas.getBoundingClientRect());
      release();
    } else if (!multi) {
      if (
        lastMargin &&
        e.timeStamp - lastMargin.time < 330 &&
        distance(lastMargin, p) < 28
      ) {
        fit();
        lastMargin = null;
      } else lastMargin = { ...p, time: e.timeStamp };
    }
    fingers.delete(e.pointerId);
    pair = null;
    if (!fingers.size) multi = false;
  }
  // Cancel browser touch defaults on this input surface only.
  screen.addEventListener(
    "touchstart",
    (e) => {
      if (e.cancelable) e.preventDefault();
    },
    { signal, passive: false },
  );
  screen.addEventListener("pointerdown", down, { signal });
  screen.addEventListener("pointermove", move, { signal, passive: true });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
    screen.addEventListener(event, end, { signal });
  window.addEventListener("blur", reset, { signal });
  document.addEventListener("visibilitychange", reset, { signal });
  const observer = new MutationObserver(reset);
  observer.observe(screen, { childList: true });
  return () => {
    reset();
    observer.disconnect();
    controller.abort();
  };
}
