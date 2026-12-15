import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { check } from "../db.js";
function key(id) {
  const s =
    id === (process.env.VPS_KEY_ID || "v1")
      ? process.env.VPS_SECRET_KEY
      : JSON.parse(process.env.VPS_PREVIOUS_KEYS || "{}")[id];
  const b = Buffer.from(s || "", "base64");
  check(b.length === 32, "Kunci enkripsi VPS belum tersedia", 503);
  return b;
}
export function seal(value, context) {
  const id = process.env.VPS_KEY_ID || "v1",
    iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key(id), iv);
  cipher.setAAD(Buffer.from(context));
  return {
    id,
    iv: iv.toString("base64"),
    data: Buffer.concat([cipher.update(value), cipher.final()]).toString(
      "base64",
    ),
    tag: cipher.getAuthTag().toString("base64"),
  };
}
export function unseal(box, context) {
  const d = createDecipheriv(
    "aes-256-gcm",
    key(box.id),
    Buffer.from(box.iv, "base64"),
  );
  d.setAAD(Buffer.from(context));
  d.setAuthTag(Buffer.from(box.tag, "base64"));
  return Buffer.concat([
    d.update(Buffer.from(box.data, "base64")),
    d.final(),
  ]).toString();
}
