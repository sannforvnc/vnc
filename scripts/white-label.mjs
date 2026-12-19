import { readdir, readFile } from "node:fs/promises";
import { forbidden } from "../backend/src/vps/public.js";
for (const dir of ["frontend/dist", "backend/src/mail/templates"]) {
  for (const file of await readdir(dir, { recursive: true })) {
    if (!/\.(js|html|css|webmanifest)$/.test(file)) continue;
    const found = (await readFile(dir + "/" + file, "utf8")).match(forbidden);
    if (found)
      throw Error("Identitas penyedia dalam " + file + ": " + found[0]);
  }
}
