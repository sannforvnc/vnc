import { check } from "../db.js";
export async function gateway(path, body) {
  check(process.env.NODE_TEST_CONTEXT && process.env.GATEWAY_API_KEY, "QRIS belum tersedia", 503);
  const res = await fetch("https://gateway.invalid/" + path, {
    method: "POST",
    headers: {
      "X-API-Key": process.env.GATEWAY_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  const data = await res.json();
  check(res.ok && data.success, "Gateway tidak dapat memproses invoice", 502);
  return data;
}

export async function create(i, send = gateway) {
  const { data: d } = await send("create-qris", {
    order_id: i.id,
    amount: i.plan.price,
  });
  check(
    d?.order_id === i.id &&
      d.amount === i.plan.price &&
      d.currency === "IDR" &&
      d.status === "PENDING" &&
      Number.isInteger(d.payable_amount) &&
      d.payable_amount >= i.plan.price &&
      d.payable_amount <= 10000000 &&
      Date.parse(d.expires_at) > Date.now() &&
      /^[a-f0-9-]{36}$/i.test(d.invoice_id),
  );
  return {
    providerId: d.invoice_id,
    total: d.payable_amount,
    expires: d.expires_at,
  };
}
export const fetchStatus = (i, send = gateway) =>
  send("check-payment", { order_id: i.id });
