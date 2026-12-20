// Validate without sourcing .env or printing values, SQL errors or plaintext.
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

function requireValue(ok, field) {
  if (!ok) {
    console.error("Pemulihan dihentikan. Periksa " + field + ".");
    process.exit(1);
  }
}
let pool;
try {
  const env = parseEnv(readFileSync(process.argv[2], "utf8"));
  const keyValid = (k) =>
    typeof k === "string" && Buffer.from(k, "base64").length === 32;
  requireValue(keyValid(env.VPS_SECRET_KEY), "VPS_SECRET_KEY asli");
  const previous = JSON.parse(env.VPS_PREVIOUS_KEYS || "{}");
  requireValue(
    previous &&
      !Array.isArray(previous) &&
      typeof previous === "object" &&
      Object.values(previous).every(keyValid),
    "VPS_PREVIOUS_KEYS",
  );
  requireValue(
    !env.GATEWAY_API_KEY && !env.CALLBACK_SECRET,
    "penonaktifan ZetaPay",
  );
  requireValue(
    !env.DATABASE_URL && !process.env.DATABASE_URL && !env.ADMIN_PASSWORD,
    "database lokal dan penghapusan ADMIN_PASSWORD dari salinan",
  );
  requireValue(
    env.PUBLIC_URL === "https://zetavnc.zeetasi.cloud" &&
      env.ADMIN_HOST === "admin.zeetasi.cloud" &&
      env.MAIL_DOMAIN === "zeetasi.cloud",
    "PUBLIC_URL, ADMIN_HOST dan MAIL_DOMAIN",
  );
  requireValue(
    env.VNC_EXTERNAL_MODE !== "public" || env.VNC_PUBLIC_HOST,
    "VNC_PUBLIC_HOST",
  );
  requireValue(
    (env.BIND || "127.0.0.1") === "127.0.0.1" &&
      (env.PORT || "3000") === "3000",
    "BIND dan PORT lokal",
  );
  if (process.argv[3] === "--database") {
    for (const k of ["VPS_SECRET_KEY", "VPS_PREVIOUS_KEYS", "VPS_KEY_ID"])
      process.env[k] = env[k] || "";
    const db = await import("../../backend/src/db.js");
    pool = db.pool;
    const { unseal } = await import("../../backend/src/vps/crypto.js");
    const [counts] =
      await db.query(`select (select count(*) from admins) admins,
      (select count(*) from users) pelanggan, (select count(*) from game_files) game,
      (select count(*) from saves) arsip, (select count(*) from emulator_instances where ended is null) sesi`);
    requireValue(Number(counts.admins) > 0, "admin dari backup");
    console.table([counts]);
    const rows = await db.query(`
      select secret, owner as context from factors
      union all select secret,'provider:'||id from provider_accounts
      union all select secret,'account-stock:'||id from account_stock
      union all select password,'server:'||id from vps_instances where password is not null
      union all select api_key,'smtp2go' from email_settings where api_key is not null
      union all select provision->'key','region:'||id from emulator_regions where provision->'key' is not null`);
    for (const { secret, context } of rows) unseal(secret, context);
    console.log(
      rows.length
        ? "Data terenkripsi dapat dibaca."
        : "Tidak ada data terenkripsi untuk membuktikan kecocokan kunci.",
    );
  }
} catch {
  console.error(
    "Periksa format konfigurasi, hasil migrasi, kunci asli dan riwayat rotasinya.",
  );
  process.exitCode = 1;
} finally {
  await pool?.end();
}
