import React, { useState, useEffect } from "react";
const money = (n) => "Rp" + Number(n).toLocaleString("id-ID");
const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
export function PaymentChoice({
  methods,
  api,
  price,
  withWallet = false,
  children,
}) {
  const [remote, setRemote] = useState(),
    [selected, select] = useState(withWallet ? "wallet" : ""),
    [amount, setAmount] = useState("");
  useEffect(() => {
    if (!methods && api)
      api("payment-methods")
        .then(setRemote)
        .catch(() => setRemote([]));
  }, [api, methods]);
  const list = methods || remote || [];
  const wallet = withWallet && selected === "wallet";
  const m = wallet ? null : list.find((x) => x.code === selected) || list[0];
  const va = list.filter((x) => x.group === "va");
  const total = price ?? Number(amount);
  const invalid = m && total > 0 && (total < m.min || total > m.max);
  const delivery = today();
  const options = (rows) =>
    rows.map((x) => (
      <option
        key={x.code}
        value={x.code}
        disabled={withWallet && (price < x.min || price > x.max)}
      >
        {x.label} (min {money(x.min)})
      </option>
    ));
  if (!withWallet && !m) return <p>Pembayaran online belum tersedia.</p>;
  return (
    <div className="payChoice">
      <label>
        Metode pembayaran
        <select
          value={wallet ? "wallet" : m?.code}
          onChange={(e) => select(e.target.value)}
        >
          {withWallet && <option value="wallet">Saldo</option>}
          {options(list.filter((x) => x.group === "qr"))}
          {va.length > 0 && (
            <optgroup label="Virtual Account">{options(va)}</optgroup>
          )}
        </select>
      </label>
      {withWallet && (
        <input
          type="hidden"
          name="payment"
          value={wallet ? "wallet" : "qris"}
        />
      )}
      {m && (
        <>
          <input type="hidden" name="method" value={m.code} />
          {price == null && (
            <label>
              Nominal top up (Rp)
              <input
                name="amount"
                type="number"
                inputMode="numeric"
                required
                min={m.min}
                max={m.max}
                step="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
          )}
          <small>
            {m.code === "qris_v1"
              ? "Nominal QRIS dapat berbeda karena kode unik."
              : m.feeBearer === "customer"
                ? "Total bayar = nominal + biaya layanan."
                : "Biaya layanan ditanggung ZetaVNC."}
          </small>
          {m.group === "va" && (
            <p>
              Virtual Account tidak bisa di-refund. Konfirmasi transfer dapat
              memakan waktu beberapa jam.
            </p>
          )}
          {invalid && (
            <p role="alert">
              Pilih nominal atau metode lain. Batas {m.label}: {money(m.min)} –{" "}
              {money(m.max)}.
            </p>
          )}
        </>
      )}
      {total > 1000000 && (
        <p>
          Tanggal pengiriman: <strong>{delivery} WIB</strong>. Produk digital
          diproses setelah pembayaran terkonfirmasi.
          <input type="hidden" name="delivery" value={delivery} />
        </p>
      )}
      {children?.(m, invalid)}
    </div>
  );
}

function QR({ payload }) {
  const [src, set] = useState();
  useEffect(() => {
    let active = true;
    import("qrcode")
      .then(({ default: q }) => q.toDataURL(payload, { width: 360 }))
      .then((url) => {
        if (active) set(url);
      })
      .catch(() => {
        if (active) set(null);
      });
    return () => {
      active = false;
    };
  }, [payload]);
  return src ? (
    <img width="240" alt="QRIS v2" src={src} />
  ) : (
    <p>
      {src === null
        ? "QRIS gagal dimuat. Muat ulang halaman."
        : "Menyiapkan QRIS…"}
    </p>
  );
}

export function Instrument({ invoice: i }) {
  const [message, say] = useState("");
  const [expired, expire] = useState(false);
  useEffect(() => {
    const timer = setTimeout(
      () => expire(true),
      Math.max(0, Date.parse(i.expires) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [i.expires]);
  if (expired || Date.parse(i.expires) <= Date.now())
    return <p>Waktu pembayaran habis. Periksa status.</p>;
  const p = i.payment;
  if (i.method === "qris_v1" && i.provider)
    return (
      <img
        style={{ maxWidth: "100%" }}
        src={"https://zeetasi.qzz.io/qr/" + i.provider}
        width="240"
        alt="QRIS v1"
      />
    );
  if (!p) return <p>Periksa status untuk memperbarui instruksi.</p>;
  return (
    <div className="instrument">
      {i.livemode === false && <b>Simulasi · jangan transfer uang</b>}
      {p.type === "qr" ? (
        <QR payload={p.qr_string} />
      ) : (
        <>
          <p>{p.display_name} · Virtual Account</p>
          <strong>{p.payment_code}</strong>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(p.payment_code);
                say("Nomor VA disalin");
              } catch {
                say("Tekan lama nomor untuk menyalin");
              }
            }}
          >
            Salin
          </button>
          <span role="status">{message}</span>
          <p>
            Transfer tepat {money(i.total)} sebelum batas waktu. Saldo atau
            pesanan diproses setelah transfer terkonfirmasi. VA tidak bisa
            di-refund.
          </p>
        </>
      )}
      {p.instructions && (
        <>
          <b>{p.instructions.title}</b>
          <ol>
            {p.instructions.steps.map((step, j) => (
              <li key={j}>{step}</li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
