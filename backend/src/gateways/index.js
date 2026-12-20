import { z } from "zod";
import { check } from "../db.js";
import { mode, request, createBody } from "./fintar.js";

export const legacyEnabled = () =>
  process.env.NODE_ENV !== "production" && !!process.env.GATEWAY_API_KEY;

const banks = [
  "va_bri",
  "va_bni",
  "va_mandiri",
  "va_permata",
  "va_cimb",
  "va_danamon",
  "va_maybank",
];
export const fields = {
  method: z.enum(["qris_v1", "qris_v2", ...banks]).optional(),
  delivery: z.iso.date().optional(),
};
const legacy = {
  code: "qris_v1",
  label: "QRIS v1",
  group: "qr",
  min: 500,
  max: 10000000,
};
let cache;
async function catalog(fetchImpl) {
  const key = process.env.FINTAR_API_KEY;
  if (cache?.key === key && cache.until > Date.now()) return cache.result;
  const fallback = ["qris", ...banks].map((code) => ({
    code,
    type: code === "qris" ? "qr" : "payment_code",
  }));
  const result = request("/payment_methods", fetchImpl)
    .then((r) => {
      if (!Array.isArray(r.data)) throw Error();
      return r.data;
    })
    .catch(() => fallback);
  cache = { key, until: Date.now() + 300000, result };
  return result;
}
export async function methods(fetchImpl) {
  const list = legacyEnabled() ? [legacy] : [];
  const feeBearer = process.env.FINTAR_FEE_BEARER || "customer";
  if (mode() === null || !["customer", "merchant"].includes(feeBearer))
    return list;
  for (const row of await catalog(fetchImpl)) {
    const va = banks.includes(row?.code);
    if (
      va
        ? row.type !== "payment_code"
        : row?.code !== "qris" || row.type !== "qr"
    )
      continue;
    const min = Math.max(va ? 1 : 1000, row.min_amount ?? (va ? 10000 : 1000)),
      max = Math.min(10000000, row.max_amount ?? 10000000);
    if (!Number.isInteger(min) || !Number.isInteger(max) || min > max) continue;
    list.push({
      code: va ? row.code : "qris_v2",
      label: va
        ? typeof row.display_name === "string"
          ? row.display_name
          : row.code.slice(3).toUpperCase()
        : "QRIS v2",
      group: va ? "va" : "qr",
      min,
      max,
      feeBearer,
    });
  }
  return list;
}

export async function selection(input, fetchImpl, allowLegacy = false) {
  const parsed = z.object(fields).parse(input);
  const { delivery } = parsed;
  const method =
    parsed.method ||
    ((allowLegacy && process.env.NODE_ENV !== "production") || legacyEnabled()
      ? "qris_v1"
      : "qris_v2");
  if (method === "qris_v1") {
    check(
      process.env.NODE_ENV !== "production" && (allowLegacy || legacyEnabled()),
      "QRIS v1 belum tersedia",
      503,
    );
    return legacy;
  }
  const m = (await methods(fetchImpl)).find((m) => m.code === method);
  check(m, "Metode pembayaran belum tersedia", 503);
  return { ...m, delivery };
}
export async function insertInvoice(q, id, uid, pid, plan, kind, m) {
  const amount = plan.price;
  const action = kind === "topup" ? "top up" : "pembayaran";
  check(Number.isSafeInteger(amount), "Nominal tidak valid", 400);
  check(
    amount >= m.min,
    "Minimal " + action + " " + m.label + " Rp" + m.min.toLocaleString("id-ID"),
    400,
  );
  check(
    amount <= m.max,
    "Maksimal " +
      action +
      " " +
      m.label +
      " Rp" +
      m.max.toLocaleString("id-ID"),
    400,
  );
  const modern = m.code !== "qris_v1";
  await q(
    "insert into invoices(id,uid,pid,plan,kind,gateway,method,livemode,fee_bearer) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [
      id,
      uid,
      pid,
      plan,
      kind,
      modern ? "fintar" : "zetapay",
      m.code,
      modern ? mode() : null,
      m.feeBearer,
    ],
  );
  if (modern) {
    const [user] = await q("select name,email from users where id=$1", [uid]);
    await q("insert into fintar_creates values($1,$2,$3,$4)", [
      id,
      createBody(id, plan, m, user, m.delivery),
      m.min,
      m.max,
    ]);
  }
}
