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
  // The legacy provider is retired for new payments; old invoices remain visible.
  const list = (methods || remote || []).filter((x) => x.code !== "qris_v1");
  const wallet = withWallet && selected === "wallet";
  const m = wallet ? null : list.find((x) => x.code === selected) || list[0];
  const total = price ?? Number(amount);
  const invalid = m && total > 0 && (total < m.min || total > m.max);
  const delivery = today();
  const qr = list.filter((x) => x.group === "qr");
  const va = list.filter((x) => x.group === "va");
  const card = (x) => {
    const active = !wallet && m?.code === x.code;
    const unavailable = total > 0 && (total < x.min || total > x.max);
    return (
      <label
        key={x.code}
        className={
          "option-card payment-card " +
          (active ? "selected" : "") +
          (unavailable ? " unavailable" : "")
        }
      >
        <input
          type="radio"
          name="method-choice"
          value={x.code}
          checked={active}
          onChange={() => select(x.code)}
          disabled={unavailable && !active}
        />
        <span className="payment-icon">
          {x.group === "va"
            ? x.label
                .replace(/^VA\s*/i, "")
                .slice(0, 3)
                .toUpperCase()
            : "QR"}
        </span>
        <span>
          <strong>{x.group === "qr" ? "QRIS" : x.label}</strong>
          <small>
            {x.group === "qr" ? "E-wallet & m-banking" : "Virtual Account"} ·
            Min {money(x.min)}
          </small>
        </span>
        <span className="radio-dot" aria-hidden="true" />
      </label>
    );
  };
  if (!withWallet && !m) return <p>Pembayaran online belum tersedia.</p>;
  return (
    <div className="payChoice">
      {price == null && m && (
        <div className="amount-section">
          <div className="step-label">
            01 <span>Nominal</span>
          </div>
          <label>
            Jumlah top up (Rp)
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
              placeholder="Masukkan nominal"
            />
          </label>
          <div className="amount-chips">
            {[10000, 25000, 50000, 100000].map((n) => (
              <button
                type="button"
                key={n}
                className={Number(amount) === n ? "active" : ""}
                onClick={() => setAmount(String(n))}
              >
                {money(n)}
              </button>
            ))}
          </div>
        </div>
      )}
      <fieldset className="payment-options">
        <legend>
          <span className="step-label">
            02 <span>Metode pembayaran</span>
          </span>
        </legend>
        {withWallet && (
          <label
            className={"option-card payment-card " + (wallet ? "selected" : "")}
          >
            <input
              type="radio"
              name="method-choice"
              checked={wallet}
              onChange={() => select("wallet")}
            />
            <span className="payment-icon">Rp</span>
            <span>
              <strong>Saldo ZetaVNC</strong>
              <small>Bayar menggunakan saldo</small>
            </span>
            <span className="radio-dot" aria-hidden="true" />
          </label>
        )}
        {qr.map(card)}
        {!!va.length && (
          <>
            <h4>Virtual Account</h4>
            <div className="bank-grid">{va.map(card)}</div>
          </>
        )}
      </fieldset>
      {withWallet && (
        <input
          type="hidden"
          name="payment"
          value={wallet ? "wallet" : "qris"}
        />
      )}
      {m && <input type="hidden" name="method" value={m.code} />}
      {m && (
        <div className="payment-summary">
          <div className="step-label">
            03 <span>Ringkasan pembayaran</span>
          </div>
          <div>
            <span>Nominal</span>
            <strong>{total ? money(total) : "—"}</strong>
          </div>
          <div>
            <span>Biaya layanan</span>
            <strong>
              {m.feeBearer === "customer"
                ? "Dihitung saat invoice dibuat"
                : "Ditanggung ZetaVNC"}
            </strong>
          </div>
          <small>Total bayar ditampilkan pada invoice sebelum transfer.</small>
          {m.group === "va" && (
            <p>
              Virtual Account tidak bisa di-refund. Konfirmasi transfer dapat
              memakan waktu beberapa jam.
            </p>
          )}
          {invalid && (
            <p role="alert">
              Batas {m.label}: {money(m.min)} – {money(m.max)}. Pilih nominal
              atau metode lain.
            </p>
          )}
        </div>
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
    <div className="qr-card">
      <img width="240" alt="Kode QR pembayaran" src={src} />
      <a className="btn" href={src} download="qris-zetavnc.png">
        Unduh QR
      </a>
    </div>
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
    <div className="instrument" aria-live="polite">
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
