import { pool, tx } from "./db.js";
import { readFile, readdir } from "node:fs/promises";
import argon2 from "argon2";
await tx(async (q) => {
  await q("create table if not exists migrations(name text primary key)");
  for (const file of (await readdir("database/migrations")).sort()) {
    if (
      (
        await q(
          "insert into migrations values($1) on conflict do nothing returning name",
          [file],
        )
      ).length
    )
      await q(await readFile("database/migrations/" + file, "utf8"));
  }
  if (process.env.ADMIN_PASSWORD?.length >= 12 && !process.env.ADMIN_EMAIL)
    throw Error("Isi ADMIN_EMAIL untuk admin pertama");
  if (process.env.ADMIN_PASSWORD?.length >= 12)
    await q(
      "insert into admins(email,hash) values($1,$2) on conflict do nothing",
      [process.env.ADMIN_EMAIL, await argon2.hash(process.env.ADMIN_PASSWORD)],
    );
});
await pool.end();
