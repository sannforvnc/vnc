import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { inspect, storeGame } from "./archive.js";
import { tx } from "./db.js";

const assets = new URL("../../game/starter/", import.meta.url);

async function readAsset({ file, sha256 }) {
  if (!/^[a-zA-Z0-9]+\.(jar|jad)$/.test(file))
    throw new Error("Nama aset katalog starter tidak valid.");
  const buffer = await readFile(new URL(file, assets));
  if (createHash("sha256").update(buffer).digest("hex") !== sha256)
    throw new Error(`SHA256 aset katalog tidak cocok: ${file}`);
  return { originalname: file, size: buffer.length, buffer };
}

export async function seedStarterCatalog() {
  const catalog = JSON.parse(
    await readFile(new URL("catalog.json", assets), "utf8"),
  );
  const entries = await Promise.all(
    catalog.map(async (game) => {
      const [jar, jad] = await Promise.all([
        readAsset(game.jar),
        readAsset(game.jad),
      ]);
      const meta = await inspect(jar, jad);
      if (meta["MIDlet-Name"] !== game.title)
        throw new Error(`Judul MIDlet tidak cocok: ${game.title}`);
      return { game, jar, jad, meta };
    }),
  );
  return tx(async (q) => {
    let added = 0;
    for (const { game, jar, jad, meta } of entries) {
      const [claimed] = await q(
        "insert into starter_catalog_imports(source_key) values($1) on conflict do nothing returning source_key",
        ["agneay/j2me-100-games/" + game.key],
      );
      if (!claimed) continue;
      // Preserve older imports and manually managed titles, including disabled games.
      const [existing] = await q(
        `select g.id from games g where g.owner is null and
          (lower(g.name)=lower($1) or exists (
            select 1 from game_versions v where v.game=g.id and v.sha=$2
          )) limit 1`,
        [game.title, game.jar.sha256],
      );
      if (existing) continue;
      const { game: id } = await storeGame(q, {
        owner: null,
        jar,
        jad,
        meta,
        body: { category: game.category },
      });
      await q("update games set description=$2 where id=$1", [
        id,
        game.description + " Sumber: J2ME Game Archive (MIT).",
      ]);
      added++;
    }
    return { added, total: entries.length };
  });
}
