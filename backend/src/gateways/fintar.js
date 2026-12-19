import { setTimeout as sleep } from "node:timers/promises";
import { check } from "../db.js";

export function mode() {
  const key = process.env.FINTAR_API_KEY;
  return /^ft_(live|test)_.+/.test(key) ? key.startsWith("ft_live_") : null;
}
const messages = {
  verification_required:
    "Pembayaran belum tersedia karena verifikasi merchant belum selesai.",
  unauthorized: "Konfigurasi pembayaran belum tersedia.",
  merchant_suspended: "Pembayaran sedang dinonaktifkan.",
  payments_paused: "Pembayaran sedang dijeda.",
  payment_method_unavailable: "Metode pembayaran tidak tersedia.",
  amount_too_small: "Nominal terlalu kecil untuk metode ini.",
  amount_too_large: "Total pembayaran melebihi batas metode ini.",
  idempotency_conflict: "Data pembayaran berubah. Hubungi bantuan.",
  rate_limited: "Pemeriksaan terlalu sering. Coba lagi nanti.",
};
function failure(code, status, requestId) {
  const message = Object.hasOwn(messages, code)
    ? messages[code]
    : code.startsWith("customer_") || code.startsWith("buyer_")
      ? "Periksa nama dan email akun."
      : code.startsWith("delivery_")
        ? "Muat ulang halaman untuk memperbarui tanggal pengiriman."
        : status >= 500
          ? "Gateway belum merespons. Cek kembali invoice di Pembayaran."
          : "Data pembayaran ditolak. Periksa pesanan atau hubungi bantuan.";
  return Object.assign(new Error(message), {
    code,
    status: status >= 500 ? 502 : status === 401 ? 503 : status,
    requestId,
    permanent: status >= 400 && status < 500 && ![408, 429].includes(status),
  });
}

// One rolling budget shared by discovery, checkout, manual checks and polling.
const recent = [],
  nextRead = new Map();
let resumeAt = 0;
export async function request(path, fetchImpl = fetch, body) {
  check(mode() !== null, "Pembayaran Fintar belum tersedia", 503);
  const read = path.startsWith("/transactions/");
  for (let attempt = 0; ; attempt++) {
    const now = Date.now();
    while (recent.length && recent[0] <= now - 60000) recent.shift();
    for (const [id, end] of nextRead) if (end <= now) nextRead.delete(id);
    if (recent.length >= 300 || now < resumeAt || nextRead.has(path))
      throw failure("rate_limited", 429);
    recent.push(now);
    if (read) nextRead.set(path, now + 1000);
    let res, json;
    try {
      res = await fetchImpl("https://api.fintar.id/v1" + path, {
        method: body ? "POST" : "GET",
        redirect: "error",
        signal: AbortSignal.timeout(12000),
        headers: {
          Authorization: "Bearer " + process.env.FINTAR_API_KEY,
          ...(body
            ? {
                "Content-Type": "application/json",
                "Idempotency-Key": body.external_id,
              }
            : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      json = await res.json().catch(() => null);
    } catch {
      throw failure("network", 502);
    }
    if (res.ok && json) return json;
    const clean = (v) =>
      typeof v === "string" &&
      /^[a-zA-Z0-9_-]{1,100}$/.test(v) &&
      !v.startsWith("ft_")
        ? v
        : undefined;
    const err = failure(
      clean(json?.error?.code) || "upstream",
      res.ok ? 502 : res.status,
      clean(json?.error?.request_id),
    );
    console.warn("Pembayaran Fintar:", err.code, err.requestId);
    const delay = Math.max(
      read ? 1000 : 0,
      250 * 2 ** attempt,
      (Number(res.headers?.get("Retry-After")) || 0) * 1000,
    );
    if (res.status === 429) {
      if (read && res.headers?.get("Retry-After"))
        nextRead.set(path, Date.now() + delay);
      else resumeAt = Date.now() + delay;
    }
    if (
      ![429, 500, 502, 503, 504].includes(res.status) ||
      attempt >= 2 ||
      delay > 2000 ||
      read
    )
      throw err;
    await sleep(delay);
  }
}

export function bankName(name, email) {
  const clean = (s) =>
    s
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[^a-zA-Z]+/g, " ")
      .trim()
      .slice(0, 30)
      .trim();
  return clean(name) || clean(email.split("@")[0]) || "Pelanggan ZetaVNC";
}
export const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
export function createBody(id, plan, m, user, delivery) {
  const va = m.group === "va";
  const minutes = va
    ? Number(process.env.FINTAR_VA_EXPIRES_MINUTES || 1440)
    : 60;
  check(
    Number.isInteger(minutes) && minutes > 0 && minutes <= 1440,
    "Masa berlaku pembayaran belum dikonfigurasi",
    503,
  );
  const name = plan.name.slice(0, 120);
  if (plan.price > 1000000)
    check(
      delivery === today(),
      "Muat ulang dan periksa tanggal pengiriman",
      400,
    );
  return {
    order_items: [{ name, price: plan.price, quantity: 1 }],
    external_id: id,
    customer: {
      name: va
        ? bankName(user.name, user.email)
        : user.name.trim().slice(0, 120) || "Pelanggan ZetaVNC",
      email: user.email,
    },
    description: "Pembayaran ZetaVNC: " + name,
    payment_methods: [va ? m.code : "qris"],
    expires_in_minutes: minutes,
    fee_bearer: m.feeBearer,
    ...(plan.price > 1000000
      ? { delivery_date: delivery, delivery_terms_shown: true }
      : {}),
  };
}

const statuses = {
  succeeded: "PAID",
  pending: "PENDING",
  expired: "EXPIRED",
  failed: "FAILED",
  canceled: "FAILED",
};
export function verify(i, d) {
  check(
    /^payreq_[A-Za-z0-9_-]+$/.test(d?.id) &&
      (!i.provider || i.provider === d.id) &&
      d.external_id === i.id &&
      d.currency === "IDR" &&
      d.livemode === i.livemode &&
      i.livemode === mode() &&
      Object.hasOwn(statuses, d.status) &&
      (!d.payment_method ||
        d.payment_method === (i.method === "qris_v2" ? "qris" : i.method)) &&
      d.fee_bearer === i.fee_bearer &&
      [d.amount, d.net, d.fee].every(
        (n) => Number.isSafeInteger(n) && n >= 0 && n <= 10000000,
      ) &&
      d.net + d.fee === d.amount &&
      (i.fee_bearer === "customer" ? d.net : d.amount) === i.plan.price &&
      (!i.total || i.total === d.amount) &&
      Number.isFinite(Date.parse(d.expires_at)),
    "Data invoice tidak cocok. Hubungi bantuan.",
    409,
  );
}
export async function create(i, snapshot, fetchImpl) {
  check(mode() === i.livemode, "Mode pembayaran tidak tersedia", 503);
  let d = await request("/transactions", fetchImpl, snapshot.body);
  verify(i, d);
  if (!d.payment && d.status === "pending") {
    const provider = d.id;
    d = await request("/transactions/" + provider, fetchImpl);
    verify({ ...i, provider }, d);
  }
  check(
    d.amount >= snapshot.minimum && d.amount <= snapshot.maximum,
    "Total bayar di luar batas metode",
    400,
  );
  const p = d.payment;
  let payment = null;
  if (d.status === "pending") {
    const text = (v) => typeof v === "string" && v.length > 0;
    if (i.method === "qris_v2") {
      check(p?.type === "qr" && text(p.qr_string), "QRIS belum tersedia", 502);
      payment = { type: p.type, qr_string: p.qr_string };
    } else {
      check(
        p?.type === "payment_code" &&
          text(p.payment_code) &&
          text(p.display_name) &&
          text(p.bank),
        "Nomor pembayaran belum tersedia",
        502,
      );
      payment = {
        type: p.type,
        payment_code: p.payment_code,
        bank: p.bank,
        display_name: p.display_name,
      };
    }
    const a = d.instructions;
    if (text(a?.title) && Array.isArray(a.steps) && a.steps.every(text))
      payment.instructions = { title: a.title, steps: a.steps };
  }
  return {
    providerId: d.id,
    total: d.amount,
    expires: d.expires_at,
    payment,
    fee: d.fee,
    net: d.net,
  };
}
export async function fetchStatus(i, fetchImpl) {
  check(mode() === i.livemode, "Mode pembayaran tidak tersedia", 503);
  const d = await request(
    "/transactions/" + encodeURIComponent(i.provider),
    fetchImpl,
  );
  verify(i, d);
  const status = statuses[d.status];
  return {
    status,
    raw: d,
    paid: status === "PAID",
    order_id: d.external_id,
    transaction: { transaction_id: d.id, amount: d.amount, paid_at: d.paid_at },
    data: {
      order_id: d.external_id,
      currency: d.currency,
      amount: i.plan.price,
      invoice_id: d.id,
      payable_amount: d.amount,
      expires_at: d.expires_at,
      status,
    },
  };
}
