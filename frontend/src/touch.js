// Use noVNC's native mouse handlers: its display already maps CSS to RFB pixels.
export function touch(screen, trackpad) {
  let held, cursor, release;
  const controller = new AbortController();
  function handle(e) {
    const canvas = screen.querySelector("canvas");
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mouse = (type) =>
      (type === "mouseup" && document.captureElement
        ? window
        : canvas
      ).dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: cursor.x,
          clientY: cursor.y,
          button: 0,
          buttons:
            type === "mouseup" ||
            (trackpad && type === "mousemove" && !held.drag)
              ? 0
              : 1,
        }),
      );
    release = () => {
      clearTimeout(held?.timer);
      if (held) mouse("mouseup");
      held = null;
    };
    if (e.type === "touchstart") {
      if (e.target !== canvas || held) return;
      const t = e.changedTouches[0];
      held = { id: t.identifier, x: t.clientX, y: t.clientY };
      if (!trackpad) cursor = { x: held.x, y: held.y };
      else
        cursor ??= { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      if (!trackpad) mouse("mousedown");
      else
        held.timer = setTimeout(() => {
          held.drag = true;
          mouse("mousedown");
        }, 400);
    } else if (held) {
      const t = Array.from(e.changedTouches).find(
        (t) => t.identifier === held.id,
      );
      if (!t) return;
      if (e.type === "touchmove") {
        const dx = t.clientX - held.x,
          dy = t.clientY - held.y;
        if (Math.abs(dx) + Math.abs(dy) > 1) {
          clearTimeout(held.timer);
          held.moved = true;
        }
        held.x = t.clientX;
        held.y = t.clientY;
        cursor.x = Math.max(rect.left, Math.min(rect.right - 1, cursor.x + dx));
        cursor.y = Math.max(rect.top, Math.min(rect.bottom - 1, cursor.y + dy));
        mouse("mousemove");
      } else {
        clearTimeout(held.timer);
        if (trackpad && !held.drag && !held.moved && e.type === "touchend")
          mouse("mousedown");
        mouse("mouseup");
        held = null;
      }
    }
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
  }
  for (const t of ["touchstart", "touchmove", "touchend", "touchcancel"])
    screen.addEventListener(t, handle, {
      capture: true,
      passive: false,
      signal: controller.signal,
    });
  window.addEventListener("blur", () => release?.(), {
    signal: controller.signal,
  });
  document.addEventListener("visibilitychange", () => release?.(), {
    signal: controller.signal,
  });
  return () => {
    release?.();
    controller.abort();
  };
}
