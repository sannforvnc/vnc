import argon2 from "argon2";
import { pool, tx, check } from "../../backend/src/db.js";
import { createInterface } from "node:readline";
const lines = createInterface({ input: process.stdin });
try {
  const email = process.argv[2]?.toLowerCase();
  for await (const pass of lines) {
    check(
      email && pass.length >= 12 && pass.length <= 128,
      "Gunakan sandi 12–128 karakter",
    );
    const hash = await argon2.hash(pass);
    await tx(async (q) => {
      const [a] = await q(
        "update admins set hash=$2 where email=$1 returning id",
        [email, hash],
      );
      check(a, "Admin tidak ditemukan");
      await q("delete from tokens where aid=$1", [a.id]);
      await q(
        "insert into audit_logs(aid,action) values($1,'Reset sandi melalui CLI')",
        [a.id],
      );
    });
    console.log(
      "Sandi admin diperbarui. Login ulang dengan 2FA yang sudah terdaftar.",
    );
    break;
  }
} finally {
  await pool.end();
}
