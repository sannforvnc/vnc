import { setTimeout as wait } from "node:timers/promises";
const limits = new Map();
export function failure(code) {
  return Object.assign(Error("Provider: " + code), { code, status: 503 });
}
export function client(account, base, headers, transport = fetch) {
  const state = limits.get(account) || { next: 0, failures: 0, blocked: 0 };
  limits.set(account, state);
  return async (path, method = "GET", body) => {
    const url = new URL(base + path);
    if (url.origin !== new URL(base).origin) throw failure("URL");
    for (let n = 0; ; n++) {
      if (state.blocked > Date.now()) throw failure("istirahat");
      const start = Math.max(Date.now(), state.next);
      state.next = start + 120;
      await wait(start - Date.now());
      let code = "waktu habis";
      try {
        const r = await transport(url, {
          method,
          redirect: "error",
          headers: { ...headers, "Content-Type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(9000),
        });
        if (r.ok) {
          const text = await r.text();
          const data = text ? JSON.parse(text) : {};
          state.failures = 0;
          return data;
        }
        code =
          {
            401: "kredensial",
            403: "akses",
            404: "tidak ditemukan",
            429: "batas",
            409: "kapasitas",
            422: "kuota",
          }[r.status] || (r.status >= 500 ? "layanan" : "permintaan");
        await r.body?.cancel();
      } catch {}
      if (!["waktu habis", "layanan", "batas"].includes(code))
        throw failure(code);
      if (++state.failures >= 6) {
        state.blocked = Date.now() + 30000;
        state.failures = 0;
      }
      // A write timeout is ambiguous. Only retry safe reads here.
      if (method !== "GET" || n >= 2) throw failure(code);
      await wait(300 * 2 ** n);
    }
  };
}
