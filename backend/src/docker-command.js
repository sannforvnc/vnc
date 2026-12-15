import { isDeepStrictEqual } from "node:util";

export const baseLimits = [
  "--read-only",
  "--tmpfs",
  "/tmp:size=64m,mode=1777",
  "--cap-drop=ALL",
  "--security-opt=no-new-privileges",
  "--memory=512m",
  "--cpus=1",
  "--pids-limit=128",
  "--log-opt",
  "max-size=5m",
  "--log-opt",
  "max-file=2",
];
export const offlineLimits = ["--network", "none", ...baseLimits];
export const gameLimits = [
  "--network",
  "zeta-game",
  "--dns",
  "1.1.1.1",
  ...baseLimits,
];
const name = /^zeta-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const names = (args) =>
  args.length > 0 && args.length <= 100 && args.every((s) => name.test(s));
const equal = isDeepStrictEqual;

export function workerAllows(a) {
  if (
    !Array.isArray(a) ||
    a.length > 105 ||
    !a.every((s) => typeof s === "string" && s.length <= 128)
  )
    return false;
  if (
    equal(a.slice(0, 2), ["rm", "-f"]) ||
    equal(a.slice(0, 2), ["volume", "rm"])
  )
    return a.length === 3 && name.test(a[2]);
  if (equal(a.slice(0, 3), ["logs", "--tail", "50"]))
    return a.length === 4 && name.test(a[3]);
  if (
    equal(a.slice(0, 4), [
      "stats",
      "--no-stream",
      "--format",
      "{{.Name}} {{.CPUPerc}} {{.MemUsage}}",
    ])
  )
    return names(a.slice(4));
  if (equal(a.slice(0, 3), ["exec", "-i", a[2]]) && name.test(a[2]))
    return (
      a.length === 6 &&
      a[3] === "socat" &&
      a[4] === "-" &&
      [
        "TCP:127.0.0.1:5900",
        "TCP:127.0.0.1:6080",
        "TCP:127.0.0.1:5901",
      ].includes(a[5])
    );
  if (a[0] === "exec" && name.test(a[1]))
    return equal(a.slice(2), ["bash", "-c", "echo >/dev/tcp/127.0.0.1/5900"]);
  if (equal(a.slice(0, 3), ["run", "-i", "--name"]) && name.test(a[3])) {
    const n = a[3],
      w = a.at(-2),
      h = a.at(-1);
    return (
      /^\d{2,3}$/.test(w) &&
      /^\d{2,3}$/.test(h) &&
      [offlineLimits, gameLimits].some((limits) =>
        equal(a, [
          "run",
          "-i",
          "--name",
          n,
          ...limits,
          "-v",
          n + ":/save",
          "zetavnc",
          w,
          h,
        ]),
      )
    );
  }
  if (
    equal(a.slice(0, 3), ["run", "--rm", "-i"]) &&
    equal(a.slice(3, 3 + offlineLimits.length), offlineLimits)
  ) {
    const rest = a.slice(3 + offlineLimits.length),
      volume = rest[1]?.split(":")[0];
    return (
      name.test(volume) &&
      (equal(rest, [
        "-v",
        volume + ":/save:ro",
        "--entrypoint",
        "tar",
        "zetavnc",
        "-cf",
        "-",
        "rms",
        "config",
      ]) ||
        equal(rest, [
          "-v",
          volume + ":/save",
          "--entrypoint",
          "tar",
          "zetavnc",
          "-xf",
          "-",
          "--no-same-owner",
          "--no-same-permissions",
        ]))
    );
  }
  return false;
}
