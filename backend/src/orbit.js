import { readFile } from "node:fs/promises";
import { upload } from "./archive.js";
import { pool, query } from "./db.js";
if (
  !(await query("select id from games where owner is null and name='Orbit'"))
    .length
) {
  const files = {};
  for (const ext of ["jar", "jad"]) {
    const originalname = "Orbit." + ext;
    const buffer = await readFile("game/" + originalname);
    files[ext] = [{ originalname, buffer, size: buffer.length }];
  }
  const { game } = await upload(null, files, {});
  await query("update games set description=$1,category=$2 where id=$3", [
    "Geser dengan D-Pad untuk mencapai bola emas. Tekan OK untuk mencetak poin. Skor disimpan di RMS.",
    "Puzzle",
    game,
  ]);
}
await pool.end();
