import zip from "yauzl";
import { crc32 } from "node:zlib";
import { createHash } from "node:crypto";
import { tx, check } from "./db.js";
function fields(text) {
  return Object.fromEntries(
    text
      .replace(/\r?\n /g, "")
      .split(/\r?\n\r?\n/)[0]
      .split(/\r?\n/)
      .map((s) => s.match(/^([\w-]+):\s*(.+)$/))
      .filter(Boolean)
      .map(([, k, v]) => [k, v.trim()]),
  );
}
export async function inspect(jar, jad) {
  const valid = (x) => check(x, "JAR/JAD tidak valid atau tidak cocok", 400);
  valid(
    jar &&
      /^[\w .()-]+\.jar$/i.test(jar.originalname) &&
      jar.size <= 8 * 1024 ** 2,
  );
  const names = new Set();
  let manifest,
    total = 0;
  try {
    await new Promise((resolve, reject) =>
      zip.fromBuffer(
        jar.buffer,
        { lazyEntries: true, strictFileNames: true },
        (err, file) => {
          if (err) return reject(err);
          file
            .on("error", reject)
            .on("end", resolve)
            .on("entry", (entry) => {
              const n = entry.fileName;
              total += entry.uncompressedSize;
              if (
                total > 32 * 1024 ** 2 ||
                names.size >= 3000 ||
                names.has(n) ||
                /\.apk$|^classes\.dex$|^AndroidManifest.xml$|\x00/i.test(n) ||
                entry.isEncrypted()
              )
                return reject(Error());
              names.add(n);
              file.openReadStream(entry, (err, stream) => {
                if (err) return reject(err);
                let sum = 0;
                const chunks = [];
                stream
                  .on("error", reject)
                  .on("data", (buf) => {
                    sum = crc32(buf, sum);
                    if (n === "META-INF/MANIFEST.MF") chunks.push(buf);
                  })
                  .on("end", () => {
                    if (sum !== entry.crc32) return reject(Error());
                    if (chunks.length) {
                      if (entry.uncompressedSize > 65536)
                        return reject(Error());
                      manifest = fields(Buffer.concat(chunks).toString());
                    }
                    file.readEntry();
                  });
              });
            });
          file.readEntry();
        },
      ),
    );
  } catch {
    valid(false);
  }
  valid(
    manifest?.["MIDlet-Name"] &&
      manifest["MIDlet-Vendor"] &&
      manifest["MIDlet-Version"] &&
      names.has(
        manifest["MIDlet-1"]?.split(",")[2]?.trim().replaceAll(".", "/") +
          ".class",
      ),
  );
  if (jad) {
    valid(/^[\w .()-]+\.jad$/i.test(jad.originalname) && jad.size <= 65536);
    const d = fields(jad.buffer.toString());
    valid(
      Number(d["MIDlet-Jar-Size"]) === jar.size &&
        d["MIDlet-Jar-URL"]?.split("/").at(-1) === jar.originalname &&
        ["MIDlet-Name", "MIDlet-Vendor", "MIDlet-Version"].every(
          (k) => d[k] === manifest[k],
        ),
    );
  }
  return manifest;
}
export async function upload(owner, files, body) {
  const jar = files.jar?.[0],
    jad = files.jad?.[0],
    meta = await inspect(jar, jad);
  return tx(async (q) => {
    const game = body.game
      ? Number(body.game)
      : (
          await q(
            "insert into games(owner,name,category) values($1,$2,$3) returning id",
            [owner, meta["MIDlet-Name"], body.category || "Arcade"],
          )
        )[0].id;
    check(
      (
        await q(
          "select id from games where id=$1 and owner is not distinct from $2 for update",
          [game, owner],
        )
      ).length,
    );
    const [{ id }] = await q(
      "insert into game_versions(game,sha,meta,bytes) values($1,$2,$3,$4) returning id",
      [
        game,
        createHash("sha256").update(jar.buffer).digest("hex"),
        meta,
        jar.size,
      ],
    );
    await q("insert into game_files values($1,$2,$3)", [
      id,
      jar.buffer,
      jad?.buffer.toString(),
    ]);
    await q("update games set current_id=$2 where id=$1", [game, id]);
    return { game, id };
  });
}
