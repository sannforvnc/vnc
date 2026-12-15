// Translate only the grabbed element. Percentages are committed once on release.
export function grab(e, locked, snap, commit, tap) {
  const node = e.currentTarget,
    owner = node.parentElement;
  if (!e.isPrimary || e.button !== 0) return;
  const rect = node.getBoundingClientRect(),
    box = owner.getBoundingClientRect(),
    id = e.pointerId;
  const x0 = e.clientX,
    y0 = e.clientY,
    cx = rect.left + rect.width / 2,
    cy = rect.top + rect.height / 2;
  let x = cx,
    y = cy,
    frame,
    moved = false,
    active = false;
  const timer = setTimeout(() => {
    if (!tap && !locked) active = true;
  }, 250);
  node.setPointerCapture(id);
  const original = node.style.transform;
  node.style.transition = "none";
  function move(event) {
    if (event.pointerId !== id) return;
    const dx = event.clientX - x0,
      dy = event.clientY - y0;
    if (!active && Math.hypot(dx, dy) <= 8) return;
    moved = true;
    if (locked) return;
    active = true;
    const limit = (v, l, r) =>
      Math.min(r, Math.max(l, snap ? Math.round(v / 12) * 12 : v));
    x = limit(cx + dx, box.left + rect.width / 2, box.right - rect.width / 2);
    y = limit(cy + dy, box.top + rect.height / 2, box.bottom - rect.height / 2);
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = null;
        node.style.transform = `translate3d(calc(-50% + ${x - cx}px), calc(-50% + ${y - cy}px),0)`;
      });
  }
  function end(event) {
    if (event.pointerId !== id) return;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    node.onpointermove =
      node.onpointerup =
      node.onpointercancel =
      node.onlostpointercapture =
        null;
    node.style.transform = original;
    node.style.transition = "";
    if (event.type !== "pointerup") return;
    if (active)
      commit({
        x: (100 * (x - box.left)) / box.width,
        y: (100 * (y - box.top)) / box.height,
      });
    else if (!moved) tap?.();
  }
  node.onpointermove = move;
  node.onpointerup = node.onpointercancel = node.onlostpointercapture = end;
}
