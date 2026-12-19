import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { z } from "zod";
import { pool, tx, check } from "./db.js";
// A human must reconcile invoice snapshots and wallet history first.
// This tool never infers historical slots from today's catalog.
const time = z.iso.datetime({ offset: true });
const schema = z.object({
  uid: z.number().int().positive(),
  expectedExpiry: time,
  periods: z
    .array(
      z.object({
        name: z.string().min(1).max(150),
        slots: z.number().int().min(1).max(100),
        afk_slots: z.number().int().min(0).max(100),
        start: time,
        end: time,
      }),
    )
    .min(1)
    .max(500),
});
try {
  const [path, mode, approval, ...extra] = process.argv.slice(2);
  check(
    path && (!mode || (mode === "--apply" && approval && !extra.length)),
    "Gunakan file.json [--apply DIGEST]",
  );
  const { uid, expectedExpiry, periods } = schema.parse(
    JSON.parse(await readFile(path, "utf8")),
  );
  await tx(async (q) => {
    await q("select pg_advisory_xact_lock(8123)");
    await q("select id from users where id=$1 for update", [uid]);
    const [sub] = await q(
      "select * from subscriptions where uid=$1 and expires>now() for update",
      [uid],
    );
    const existing = await q(
      "select * from rental_periods where uid=$1 order by starts",
      [uid],
    );
    const last = periods.at(-1);
    check(
      sub &&
        +sub.expires === Date.parse(expectedExpiry) &&
        Date.parse(last.end) === +sub.expires,
      "Masa aktif berubah",
    );
    check(
      Date.parse(periods[0].start) <= Date.now() &&
        periods.every(
          (p, i) =>
            Date.parse(p.end) > Date.parse(p.start) &&
            (!i || Date.parse(p.start) === Date.parse(periods[i - 1].end)),
        ),
      "Periode tidak berurutan",
    );
    const digest = createHash("sha256")
      .update(JSON.stringify({ sub, existing, periods }))
      .digest("hex");
    if (!mode) {
      console.log(
        JSON.stringify(
          { before: { sub, existing }, after: periods, digest },
          null,
          2,
        ),
      );
      return;
    }
    check(approval === digest, "Jalankan dry-run kembali");
    check(
      !(
        await q(
          "select from emulator_instances where uid=$1 and ended is null",
          [uid],
        )
      ).length,
      "Masih ada sesi aktif",
    );
    await q("delete from rental_periods where uid=$1", [uid]);
    for (const p of periods)
      await q(
        "insert into rental_periods(uid,starts,ends,name,slots,afk_slots) values($1,$2,$3,$4,$5,$6)",
        [uid, p.start, p.end, p.name, p.slots, p.afk_slots],
      );
    await q(
      "update subscriptions set name=$2,slots=$3,afk_slots=$4 where uid=$1",
      [uid, last.name, last.slots, last.afk_slots],
    );
    await q("insert into audit_logs(action) values($1)", [
      "Pemulihan kuota #" + uid + " " + digest,
    ]);
  });
} finally {
  await pool.end();
}
