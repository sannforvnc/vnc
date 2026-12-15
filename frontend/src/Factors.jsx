import React, { useState } from "react";
export function Factors({ api, run, tell }) {
  const [d, set] = useState({});
  return (
    <details
      className="shelf"
      onToggle={(e) => {
        if (!e.currentTarget.open) set({});
      }}
    >
      <summary>Verifikasi dua langkah</summary>
      {d.recovery ? (
        <>
          <p>Simpan kode cadangan sekali pakai di tempat aman.</p>
          {d.recovery.map((x) => (
            <p key={x}>{x}</p>
          ))}
          <button onClick={() => set({})}>Selesai</button>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget,
              b = Object.fromEntries(new FormData(f));
            b.action = e.nativeEvent.submitter.value;
            run(async () => {
              const r = await api("factor", b);
              set(r);
              f.reset();
              tell(
                r.off
                  ? "2FA dinonaktifkan"
                  : r.recovery
                    ? "2FA aktif"
                    : "Masukkan kunci ke aplikasi autentikator.",
              );
            });
          }}
        >
          {d.key && (
            <p>
              Kunci manual (30 detik, 6 digit): <code>{d.key}</code>
            </p>
          )}
          <input
            name="password"
            type="password"
            required
            autoComplete="current-password"
            placeholder="Kata sandi akun"
          />
          <input
            name="code"
            placeholder="Kode untuk konfirmasi atau menonaktifkan"
            autoComplete="one-time-code"
          />
          <button value={d.key ? "confirm" : "begin"}>
            {d.key ? "Konfirmasi" : "Siapkan 2FA"}
          </button>
          <button value="disable">Nonaktifkan dengan kode</button>
        </form>
      )}
    </details>
  );
}
export function Forgot({ api, run, tell }) {
  return (
    <details>
      <summary>Lupa kata sandi?</summary>
      <p>
        Hanya untuk Telegram pribadi yang sudah ditautkan admin. Jika belum,
        hubungi support@zeetasi.my.id.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget,
            b = Object.fromEntries(new FormData(f));
          const request = e.nativeEvent.submitter.value === "send";
          run(async () => {
            await api("forgot", request ? { email: b.email } : b);
            tell(
              request
                ? "Jika terdaftar, periksa Telegram."
                : "Kata sandi diperbarui. Silakan masuk.",
            );
            if (!request) f.reset();
          });
        }}
      >
        <input required name="email" type="email" placeholder="Email" />
        <button value="send">Kirim kode</button>
        <input
          name="code"
          autoComplete="one-time-code"
          placeholder="Kode pemulihan"
        />
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          placeholder="Kata sandi baru"
        />
        <button value="reset">Ubah kata sandi</button>
      </form>
    </details>
  );
}
