import React, { useState, useEffect } from "react";
const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};
const form = (e) => Object.fromEntries(new FormData(e.currentTarget));
const otp = (
  <input name="otp" placeholder="Kode 2FA (jika aktif)" autoComplete="off" />
);
function Code({ name = "code", label = "Kode 6 digit" }) {
  return (
    <label>
      {label}
      <input
        name={name}
        inputMode="numeric"
        pattern="[0-9]{6}"
        maxLength={6}
        autoComplete="one-time-code"
        required
      />
    </label>
  );
}
export function CustomerLogin({ api, run, tell, reg, qs }) {
  const params = new URLSearchParams(location.hash.slice(1));
  const [link, setLink] = useState(params.get("reset")),
    [mode, set] = useState(link ? "reset" : reg ? "register" : "login"),
    [email, address] = useState(params.get("email") || ""),
    [sent, mark] = useState(!!link),
    [google, enable] = useState(false),
    [proof, hold] = useState("");
  useEffect(() => {
    if (link) history.replaceState(null, "", location.pathname);
    if (Object.values(config).every(Boolean))
      api("config")
        .then((r) => enable(r.googleLogin))
        .catch(() => {});
  }, []);
  const [remember, setRemember] = useState(false);
  const done = () => {
    const next = sessionStorage.getItem("afterLogin");
    sessionStorage.removeItem("afterLogin");
    location.assign(
      qs
        ? "/packages" + qs
        : next && /^\/[a-z0-9-]+(?:\/[a-f0-9-]+)?(?:[?#].*)?$/.test(next)
          ? next
          : "/dashboard",
    );
  };
  const switchTo = (m, s = false) => {
    setLink(null);
    hold("");
    set(m);
    mark(s);
  };
  const route = {
    reset: "forgot-password",
    verify: "resend-verification",
    code: "request-login-code",
  };
  const ordinary = ["register", "login"].includes(mode);
  const send = async () => {
    await api(route[mode], { email });
    mark(true);
    tell("Jika memenuhi syarat, kode dikirim. Periksa juga folder spam.");
  };
  async function googleLogin(idToken, data = {}) {
    const r = await api("auth/google", { idToken, ...data, remember });
    if (r.linkRequired) {
      hold(idToken);
      set("link");
      return;
    }
    done();
  }
  async function popup() {
    const [
      { initializeApp },
      {
        getAuth,
        GoogleAuthProvider,
        signInWithPopup,
        setPersistence,
        inMemoryPersistence,
        signOut,
      },
    ] = await Promise.all([import("firebase/app"), import("firebase/auth")]);
    const auth = getAuth(initializeApp(config));
    await setPersistence(auth, inMemoryPersistence);
    const result = await signInWithPopup(auth, new GoogleAuthProvider());
    try {
      const token = await result.user.getIdToken();
      hold(token);
      await googleLogin(token);
    } finally {
      await signOut(auth);
    }
  }
  const submit = (e) => {
    e.preventDefault();
    const data = { ...form(e), remember };
    run(async () => {
      if (proof) return googleLogin(proof, data);
      if (!ordinary && !sent) return send();
      if (mode === "login") {
        try {
          await api("login", data);
        } catch (err) {
          if (err.needsVerification) switchTo("verify");
          throw err;
        }
        return done();
      }
      if (mode === "register") {
        await api("register", data);
        switchTo("verify", true);
        return;
      }
      if (mode === "reset") {
        await api("reset-password", { ...data, link });
        switchTo("login");
        tell("Sandi diubah. Silakan masuk kembali.");
        return;
      }
      await api(mode === "verify" ? "verify-email" : "login-code", data);
      done();
    });
  };
  return (
    <>
      <h2>
        {proof
          ? mode === "link"
            ? "Tautkan Google"
            : "Konfirmasi Google"
          : {
              register: "Buat akun",
              login: "Selamat datang",
              verify: "Verifikasi email",
              reset: "Atur ulang sandi",
              code: "Masuk dengan kode",
            }[mode]}
      </h2>
      {ordinary && google && !proof && (
        <button className="google" onClick={() => run(popup)}>
          Lanjutkan dengan Google
        </button>
      )}
      {sent && !link && (
        <p>
          Kode berlaku 10 menit. Jika sudah terdaftar, masuk atau atur ulang
          sandi.
        </p>
      )}
      <form key={mode + !!proof} onSubmit={submit}>
        <input hidden name="website" tabIndex={-1} autoComplete="off" />
        {mode === "register" && !proof && (
          <label>
            Nama
            <input name="name" required maxLength={150} />
          </label>
        )}
        {!proof && (
          <label>
            Email
            <input
              type="email"
              name="email"
              value={email}
              onChange={(e) => address(e.target.value)}
              required
              readOnly={sent}
            />
          </label>
        )}
        {mode === "link" && (
          <>
            <p>Masukkan sandi akun lama atau kode dari email.</p>
            <input name="code" placeholder="Kode email" inputMode="numeric" />
          </>
        )}
        {sent && !link && <Code />}
        {((ordinary && !proof) ||
          (mode === "reset" && sent) ||
          mode === "link") && (
          <label>
            {mode === "reset" ? "Kata sandi baru" : "Kata sandi"}
            <input
              type="password"
              name="password"
              minLength="12"
              required={mode !== "link"}
              placeholder="Minimal 12 karakter"
            />
          </label>
        )}
        {mode !== "reset" && (
          <label>
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />{" "}
            Ingat saya di perangkat ini (30 hari)
          </label>
        )}
        {(proof || mode === "login" || (sent && mode !== "reset")) && otp}
        <button className="primary">
          {proof
            ? "Lanjutkan"
            : ordinary
              ? reg
                ? "Daftar Gratis"
                : "Masuk"
              : !sent
                ? "Kirim kode"
                : mode === "reset"
                  ? "Simpan sandi"
                  : "Verifikasi & masuk"}
        </button>
      </form>
      <div className="email-actions">
        {sent && !link && (
          <button onClick={() => run(send)}>
            Kirim ulang setelah 60 detik
          </button>
        )}
        {ordinary && !proof && (
          <button onClick={() => switchTo("code")}>
            Masuk dengan kode email
          </button>
        )}
        {mode !== "reset" && (
          <button onClick={() => switchTo("reset")}>Lupa kata sandi?</button>
        )}
        <a href={(mode === "login" && !proof ? "/register" : "/login") + qs}>
          {mode === "login" && !proof
            ? "Belum punya akun? Daftar gratis"
            : "Kembali ke halaman masuk"}
        </a>
      </div>
    </>
  );
}
export function Announcement({ api }) {
  const [text, set] = useState("");
  useEffect(() => {
    api("announcement")
      .then((r) => set(r.announcement))
      .catch(() => {});
  }, []);
  return text ? (
    <div className="mail-notice" role="status">
      {text}
    </div>
  ) : null;
}
export function Verify({ account, api, run, tell }) {
  return (
    <details className="shelf">
      <summary>
        Verifikasi {account.email} sebelum{" "}
        {new Date(account.verification_deadline).toLocaleDateString("id-ID")}{" "}
        untuk membeli dan memulai sesi
      </summary>
      <button
        onClick={() =>
          run(async () => {
            await api("resend-verification", { email: account.email });
            tell("Periksa email. Kirim ulang setelah 60 detik.");
          })
        }
      >
        Kirim kode
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = form(e);
          run(async () => {
            await api("verify-email", { email: account.email, ...data });
            location.reload();
          });
        }}
      >
        <Code />
        {otp}
        <button>Verifikasi</button>
      </form>
    </details>
  );
}
export function Account({ account, api, run, tell }) {
  const [data, set] = useState(),
    [action, choose] = useState("change"),
    [pending, wait] = useState();
  const load = () => api("account").then(set);
  useEffect(() => {
    load().catch((e) => tell(e.message));
  }, []);
  if (!data) return null;
  return (
    <article>
      <h3>Keamanan akun</h3>
      <p>
        Google {account.google_linked ? "tertaut" : "belum tertaut"} · Email{" "}
        {account.email_verified_at ? "terverifikasi" : "belum terverifikasi"}
      </p>
      {!account.has_password && (
        <p>
          Gunakan Lupa kata sandi di halaman masuk untuk membuat sandi sebelum
          mengatur 2FA atau membuka layanan yang meminta sandi.
        </p>
      )}
      <details>
        <summary>Perangkat aktif ({data.sessions.length})</summary>
        {data.sessions.map((s) => (
          <p key={s.session_id} style={{ overflowWrap: "anywhere" }}>
            {s.device} ·{" "}
            {s.current ? (
              "Perangkat ini"
            ) : (
              <button
                onClick={() =>
                  run(async () => {
                    await api("account/revoke", { id: s.session_id });
                    await load();
                  })
                }
              >
                Keluarkan
              </button>
            )}
          </p>
        ))}
      </details>
      <details>
        <summary>Preferensi email</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const b = form(e);
            run(async () => {
              await api("account/preferences", {
                lang: b.lang,
                reminders: !!b.reminders,
                announcements: !!b.announcements,
                servers: !!b.servers,
                receipts: !!b.receipts,
              });
              tell("Preferensi disimpan");
            });
          }}
        >
          <select name="lang" defaultValue={data.prefs?.lang}>
            <option value="id">Indonesia</option>
            <option value="en">English</option>
          </select>
          {Object.entries({
            reminders: "Masa aktif",
            announcements: "Pengumuman",
            receipts: "Kuitansi",
            servers: "VPS siap",
          }).map(([k, v]) => (
            <label key={k}>
              <input
                type="checkbox"
                defaultChecked={data.prefs?.[k] ?? true}
                name={k}
              />
              {v}
            </label>
          ))}
          Email keamanan selalu aktif.<button>Simpan preferensi</button>
        </form>
      </details>
      <details>
        <summary>Ganti email atau hapus akun</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const b = form(e);
            run(async () => {
              await api("account/change", { action, ...pending, ...b });
              if (pending) location.assign("/login");
              else wait(b);
            });
          }}
        >
          <select disabled={!!pending} onChange={(e) => choose(e.target.value)}>
            <option value="change">Ganti email</option>
            <option value="delete">Hapus akun</option>
          </select>
          {action === "change" ? (
            <>
              <p>
                Konfirmasi kedua alamat. Google akan dilepas. Buat sandi lewat
                Lupa kata sandi bila perlu.
              </p>
              <input
                type="email"
                name="email"
                required
                readOnly={!!pending}
                placeholder="Email baru"
              />
            </>
          ) : (
            <p>
              Akun dinonaktifkan permanen dan identitas profil dihapus. Riwayat
              transaksi dan layanan tetap tersimpan.
            </p>
          )}
          {pending && (
            <>
              <Code label="Kode email saat ini" />
              {action === "change" && (
                <Code label="Kode email baru" name="newCode" />
              )}
              {otp}
              <button type="button" onClick={() => wait(null)}>
                Batalkan
              </button>
            </>
          )}
          <button>
            {pending
              ? action === "delete"
                ? "Hapus permanen"
                : "Konfirmasi perubahan"
              : "Minta kode konfirmasi"}
          </button>
        </form>
      </details>
    </article>
  );
}
export function MailAdmin({ api, run, tell }) {
  const [data, set] = useState(),
    [uid, user] = useState("");
  const load = () =>
    api("email" + (uid ? "?uid=" + encodeURIComponent(uid) : "")).then(set);
  useEffect(() => {
    load().catch((e) => tell(e.message));
  }, []);
  function submit(e) {
    e.preventDefault();
    const b = form(e);
    if (b.deadline) b.deadline = new Date(b.deadline).toISOString();
    if (b.send) b.send = true;
    if (b.key) e.target.reset();
    run(async () => {
      await api("email", b);
      tell("Perubahan disimpan");
      await load();
    });
  }
  if (!data) return <article>Memeriksa DNS & sertifikat…</article>;
  const date = (v) =>
    v ? new Date(v).toLocaleString("id-ID") : "Tidak diketahui";
  return (
    <>
      <article>
        <h3>SMTP2GO · {data.configured ? "Terkonfigurasi" : "Belum diatur"}</h3>
        <form onSubmit={submit}>
          <label>
            Ganti API key
            <input
              type="password"
              name="key"
              required
              autoComplete="new-password"
            />
          </label>
          <button>Validasi & simpan</button>
        </form>
        <h3>DNS email</h3>
        {["SPF", "DKIM", "DMARC", "verified"].map((k) => (
          <p key={k}>
            {k}: {data.dns[k] ? "Terdeteksi" : "Belum terkonfirmasi"}
          </p>
        ))}
        {data.dns.cnames.map(({ name, records, target }, i) => (
          <p key={i}>
            {name || "CNAME belum tersedia"} → {records.join(", ") || "—"}{" "}
            {target && " (target: " + target + ")"}
          </p>
        ))}
        <strong>
          Tetap perpanjang domain lama. RealVNC bergantung pada {data.vnc}{" "}
          (DNS-only).
        </strong>
        {data.domains.map((d) => (
          <p key={d.host}>
            {d.host} · Domain {d.zone}: {date(d.expires)} · TLS:{" "}
            {date(d.certificate?.until)}{" "}
            {d.certificate &&
              !d.certificate.trusted &&
              " (rantai tidak tepercaya)"}
          </p>
        ))}
      </article>
      <article>
        <h3>Verifikasi pelanggan</h3>
        <form onSubmit={submit}>
          <label>
            Batas verifikasi: {date(data.settings.deadline)}
            <input required type="datetime-local" name="deadline" />
          </label>
          <button>Ubah batas</button>
        </form>
        <form onSubmit={submit}>
          <input
            type="number"
            min="1"
            required
            name="uid"
            placeholder="ID pelanggan"
          />
          <button>Kirim ulang verifikasi</button>
        </form>
        <h3>Pengumuman</h3>
        <form onSubmit={submit}>
          <textarea
            name="announcement"
            maxLength="300"
            defaultValue={data.settings.announcement}
            placeholder="Kosongkan untuk menutup banner"
          />
          <label>
            <input type="checkbox" name="send" /> Juga kirim lewat email
          </label>
          <button>Terbitkan</button>
        </form>
      </article>
      <article>
        <h3>Aktivitas email</h3>
        {["bounce", "spam", "unsubscribe"].map((k) => (
          <span key={k}>
            {k}: {data.events.find((e) => e.reason === k)?.count || 0} ·{" "}
          </span>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(load);
          }}
        >
          <input
            type="number"
            min="1"
            placeholder="Semua pelanggan"
            value={uid}
            onChange={(e) => user(e.target.value)}
          />
          <button>Filter log</button>
        </form>
        {data.logs.map((l, i) => (
          <p key={i}>
            {date(l.created)} · #{l.uid} · {l.kind} · {l.status} {l.email_id}
          </p>
        ))}
      </article>
    </>
  );
}
