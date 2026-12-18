export const mobile = () =>
  navigator.connection?.saveData ||
  navigator.connection?.type === "cellular" ||
  matchMedia("(max-width: 680px)").matches;
export function watch({
  id,
  initial,
  api,
  screen,
  rfb,
  tune,
  status,
  rate,
  clear,
  changing,
}) {
  let stopped = false,
    suspended = false,
    retry,
    timeout,
    hide,
    attempt = 0,
    frames = 0,
    fallback = false,
    generation = 0;
  function release() {
    clearTimeout(retry);
    clearTimeout(timeout);
    generation++;
    const old = rfb.current;
    rfb.current = null;
    old?.disconnect();
  }
  function disconnected(direct) {
    if (stopped || suspended || changing?.current) return;
    clear();
    if (direct) fallback = true;
    status(
      fallback
        ? "Koneksi langsung gagal · mencoba relay…"
        : "Terputus · mencoba lagi…",
    );
    retry = setTimeout(
      () => connect(),
      direct ? 0 : Math.min(15000, 500 * 2 ** attempt++),
    );
  }
  async function connect(info) {
    const version = ++generation;
    let direct;
    try {
      const [{ default: RFB }, access] = await Promise.all([
        import("@novnc/novnc"),
        info?.password ? info : api("access", { id }),
      ]);
      if (version !== generation || changing?.current) return;
      direct = !fallback && access.direct;
      const viewer = (rfb.current = new RFB(
        screen.current,
        direct?.url || location.origin.replace(/^http/, "ws") + "/vnc/" + id,
        {
          credentials: { password: access.password },
          wsProtocols: direct ? ["binary", direct.ticket] : ["binary"],
        },
      ));
      viewer.showDotCursor = false;
      tune(viewer);
      const d = viewer._display;
      if (d?.flip) {
        const flip = d.flip.bind(d);
        d.flip = (...args) => {
          frames++;
          return flip(...args);
        };
      }
      timeout = setTimeout(
        () => {
          if (version === generation) {
            release();
            disconnected(direct);
          }
        },
        direct ? 7000 : 15000,
      );
      viewer.addEventListener("connect", () => {
        if (version !== generation) return;
        clearTimeout(timeout);
        attempt = 0;
        status(
          direct
            ? "Online · langsung"
            : fallback
              ? "Online · relay (jalur langsung gagal)"
              : "Online",
        );
      });
      viewer.addEventListener("disconnect", () => {
        if (version !== generation) return;
        clearTimeout(timeout);
        rfb.current = null;
        disconnected(direct);
      });
    } catch {
      if (version === generation) {
        release();
        disconnected(direct);
      }
    }
  }
  function visibility() {
    clearTimeout(hide);
    clear();
    if (document.hidden)
      hide = setTimeout(() => {
        suspended = true;
        release();
        status("Layar dijeda · sesi tetap berjalan");
      }, 120000);
    else if (suspended) {
      suspended = false;
      fallback = false;
      connect();
    }
  }
  document.addEventListener("visibilitychange", visibility);
  if (document.hidden) visibility();
  connect(initial);
  const meter = setInterval(() => {
    rate(frames);
    frames = 0;
  }, 1000);
  return () => {
    stopped = true;
    clearInterval(meter);
    clearTimeout(hide);
    document.removeEventListener("visibilitychange", visibility);
    release();
  };
}
