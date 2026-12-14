import { spawn } from "node:child_process";
import { check, tx } from "./db.js";
import { limits } from "./runtime.js";
function archive(id, data) {
  return new Promise((resolve, reject) => {
    const p = spawn(
      "docker",
      [
        "run",
        "--rm",
        "-i",
        ...limits,
        "-v",
        `zeta-${id}:/save${data ? "" : ":ro"}`,
        "--entrypoint",
        "tar",
        "zetavnc",
        ...(data
          ? ["-xf", "-", "--no-same-owner", "--no-same-permissions"]
          : ["-cf", "-", "rms", "config"]),
      ],
      { timeout: 30000 },
    );
    const out = [];
    let bytes = 0;
    p.stdout.on("data", (buf) => {
      bytes += buf.length;
      if (bytes > 16 * 1024 ** 2) p.kill();
      else out.push(buf);
    });
    p.stderr.resume();
    p.stdin.on("error", () => {});
    p.on("error", reject);
    p.on("close", (code) =>
      code === 0
        ? resolve(Buffer.concat(out))
        : reject(
            Object.assign(Error("Cadangan gagal. Periksa RMS dan kapasitas."), {
              status: 409,
            }),
          ),
    );
    p.stdin.end(data);
  });
}
export async function save(uid, id, restore) {
  return tx(async (q) => {
    check(
      (
        await q(
          "select id from emulator_instances where id=$1 and uid=$2 and ended is not null for update",
          [id, uid],
        )
      ).length,
      "Hentikan emulator sebelum mengelola RMS",
      409,
    );
    if (restore) {
      const [row] = await q("select data from saves where instance=$1", [id]);
      check(row, "Belum ada cadangan", 404);
      await archive(id, row.data);
    } else {
      const data = await archive(id);
      await q(
        "insert into saves(instance,data) values($1,$2) on conflict(instance) do update set data=$2,created=now()",
        [id, data],
      );
    }
    return { ok: true };
  });
}
