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
const archiveError =
  "ZIP harus berisi tepat satu JAR MIDlet J2ME asli dan, jika ada, satu JAD pasangannya.";
const dexError =
  "Paket berisi DEX/APK Android atau data J2ME Loader. pp.jar/res.jar saja bukan game J2ME. Gunakan JAR MIDlet asli.";

async function scan(buffer, collect) {
  const names = new Set(),
    files = new Map();
  let total = 0;
  return new Promise((resolve, reject) => {
    zip.fromBuffer(
      buffer,
      { lazyEntries: true, strictFileNames: true },
      (error, file) => {
        if (error) return reject(error);
        const fail = (error) => {
          file.close();
          reject(error);
        };
        file.on("error", fail).on("end", () => resolve({ names, files }));
        file.on("entry", (entry) => {
          const n = entry.fileName,
            limit = collect(n);
          total += entry.uncompressedSize;
          if (/\.(dex|apk)$|(^|\/)AndroidManifest\.xml$/i.test(n))
            return fail(Object.assign(Error(dexError), { status: 400 }));
          if (
            total > 32 * 1024 ** 2 ||
            names.size >= 3000 ||
            names.has(n) ||
            n.includes("\x00") ||
            entry.isEncrypted() ||
            (limit && entry.uncompressedSize > limit)
          )
            return fail(Error("Invalid archive"));
          names.add(n);
          file.openReadStream(entry, (error, stream) => {
            if (error) return fail(error);
            let sum = 0;
            const chunks = [];
            stream
              .on("error", fail)
              .on("data", (buf) => {
                sum = crc32(buf, sum);
                if (limit) chunks.push(buf);
              })
              .on("end", () => {
                if (sum !== entry.crc32) return fail(Error("Invalid checksum"));
                if (limit) files.set(n, Buffer.concat(chunks));
                file.readEntry();
              });
          });
        });
        file.readEntry();
      },
    );
  });
}

async function unpack(bundle) {
  check(bundle.size <= 8 * 1024 ** 2, archiveError, 400);
  const fileLimit = (n) =>
    /\.jar$/i.test(n) ? 8 * 1024 ** 2 : /\.jad$/i.test(n) ? 65536 : 0;
  let contents;
  try {
    contents = await scan(bundle.buffer, fileLimit);
  } catch (error) {
    if (error.status) throw error;
    check(false, archiveError, 400);
  }
  const members = (ext) =>
    [...contents.files]
      .filter(([n]) => n.toLowerCase().endsWith(ext))
      .map(([n, buffer]) => ({
        originalname: n.split("/").at(-1),
        size: buffer.length,
        buffer,
      }));
  const jars = members(".jar"),
    jads = members(".jad");
  if (!jars.length && contents.names.has("META-INF/MANIFEST.MF")) {
    return [
      {
        ...bundle,
        originalname: bundle.originalname.replace(/\.zip$/i, ".jar"),
      },
      undefined,
    ];
  }
  check(jars.length === 1 && jads.length <= 1, archiveError, 400);
  return [jars[0], jads[0]];
}

export async function inspect(jar, jad) {
  const valid = (x) =>
    check(
      x,
      "JAR/JAD tidak valid atau tidak cocok. Gunakan JAR MIDlet J2ME asli.",
      400,
    );
  valid(
    jar &&
      /^[\w .()-]+\.jar$/i.test(jar.originalname) &&
      jar.size <= 8 * 1024 ** 2,
  );
  let parsed;
  try {
    parsed = await scan(jar.buffer, (n) =>
      n === "META-INF/MANIFEST.MF" ? 65536 : 0,
    );
  } catch (error) {
    if (error.status) throw error;
    valid(false);
  }
  const { names, files } = parsed;
  const manifest = fields(files.get("META-INF/MANIFEST.MF")?.toString() || "");
  valid(
    manifest["MIDlet-1"]?.split(",")[2]?.trim() &&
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
  let jar = files.jar?.[0],
    jad = files.jad?.[0];
  check(!/\.(apk|dex)$/i.test(jar?.originalname || ""), dexError, 400);
  if (/\.zip$/i.test(jar?.originalname || "")) {
    check(!jad, "Untuk ZIP, sertakan JAD opsional di dalam arsip.", 400);
    [jar, jad] = await unpack(jar);
  }
  const meta = await inspect(jar, jad);
  return tx((q) => storeGame(q, { owner, jar, jad, meta, body }));
}

export async function storeGame(q, { owner, jar, jad, meta, body }) {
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
}
