import { readFileSync } from "node:fs";
import { freemem } from "node:os";
const MiB = 1024 ** 2;
export function available() {
  try {
    const m = readFileSync("/proc/meminfo", "utf8").match(
      /MemAvailable:\s+(\d+)/,
    );
    if (m) return +m[1] * 1024;
  } catch {}
  return freemem();
}
export function suggestion(h, used = 0) {
  if (!h) return 0;
  const room = Math.max(0, h.free - 700 * MiB);
  const bytes = Math.max(192 * MiB, 1.5 * (h.sessionBytes || 0));
  const cpu = Math.max(0, (h.cpu || 1) * 0.8 - (h.load || 0));
  return Math.min(
    100,
    used +
      Math.floor(
        Math.min(
          room / (h.sessionBytes ? bytes : 512 * MiB),
          cpu / Math.max(0.15, h.sessionCPU || 0),
        ),
      ),
  );
}
export function canStart(h, used, max) {
  return (
    h &&
    used < max &&
    h.free > 700 * MiB &&
    (!h.sessionBytes || suggestion(h, used) > used)
  );
}
export function measured(stats) {
  let cpu = 0,
    bytes = 0,
    count = 0;
  for (const row of stats.split("\n")) {
    const m = row.match(/^zeta-[a-f0-9-]+ ([\d.]+)% ([\d.]+)([KMG]iB)/);
    if (!m) continue;
    cpu += +m[1] / 100;
    bytes += +m[2] * 1024 ** { KiB: 1, MiB: 2, GiB: 3 }[m[3]];
    count++;
  }
  return count ? { sessionCPU: cpu / count, sessionBytes: bytes / count } : {};
}

let previous;
export function throughput() {
  try {
    const total = readFileSync("/proc/net/dev", "utf8")
      .split("\n")
      .slice(2)
      .reduce((sum, line) => {
        const [device, rx, , , , , , , , tx] = line.trim().split(/\s+/);
        return !device || device === "lo:"
          ? sum
          : sum + Number(rx) + Number(tx);
      }, 0);
    const now = performance.now();
    const value = previous
      ? Math.max(
          0,
          Math.round(((total - previous.total) * 1000) / (now - previous.now)),
        )
      : 0;
    previous = { total, now };
    return value;
  } catch {
    return 0;
  }
}
