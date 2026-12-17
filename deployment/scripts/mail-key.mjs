import { pool } from "../../backend/src/db.js";
import { key, validate, saveKey } from "../../backend/src/mail/provider.js";
try {
  const stored = await key();
  if (process.argv[2] === "status") console.log(stored ? "yes" : "no");
  else {
    let raw = "";
    for await (const chunk of process.stdin) raw += chunk;
    const value = raw.trim() || stored;
    const verified = await validate(value, process.env.MAIL_DOMAIN);
    if (value !== stored || process.env.SMTP2GO_API_KEY === value)
      await saveKey(value);
    console.log(
      "SMTP2GO: tersimpan & tervalidasi ya (api-****" +
        value.slice(-4) +
        "); domain terverifikasi: " +
        verified,
    );
  }
} catch {
  console.error(
    "SMTP2GO gagal. Periksa format api- + 32 karakter, koneksi, izin Emails dan verifikasi domain pengirim.",
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
