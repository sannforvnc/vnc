import React, { useState } from "react";

export default function ViewerHelp({ sessionId, requestAccess, notify }) {
  const [connection, setConnection] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const address = connection?.external
    ? `${connection.external.host}::${connection.external.port}`
    : "";

  async function loadConnection() {
    setConnection(null);
    setShowPassword(false);
    setError("");
    setLoading(true);
    try {
      setConnection(await requestAccess(sessionId));
    } catch {
      setError(
        "Detail koneksi gagal dimuat. Pastikan sesi masih Online, lalu coba lagi.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function downloadVpn() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/vpn/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: sessionId }),
      });
      if (!res.ok) throw Error((await res.json()).error || "Profil VPN gagal dimuat.");
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "ZetaVNC.conf";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      await loadConnection();
    } catch (error) {
      setError(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function copy(value, label) {
    try {
      await navigator.clipboard.writeText(value);
      notify(`${label} disalin`);
    } catch {
      notify("Tidak dapat menyalin. Pilih lalu salin teks secara manual.");
    }
  }

  return (
    <details
      className="viewer-help"
      onToggle={(event) => {
        if (!event.currentTarget.open) setShowPassword(false);
      }}
    >
      <summary>RealVNC Viewer · butuh VPN</summary>
      <p>
        Aplikasi terpisah untuk Android atau komputer. Jika belum punya profil
        VPN, unduh profil dari sini atau pilih Main di Web.
      </p>
      <ol>
        <li>
          Pasang RealVNC Viewer dan WireGuard dari toko aplikasi perangkat.
        </li>
        <li>Unduh profil, impor ke WireGuard satu kali, lalu aktifkan VPN. Simpan profil ini untuk perangkat Anda sendiri.</li>
        <li>
          Muat detail di bawah, tambah koneksi di RealVNC Viewer, lalu masukkan
          alamat dan password VNC sesi. Jika ada kolom username, biarkan kosong.
        </li>
      </ol>
      <button type="button" disabled={loading} onClick={downloadVpn}>
        Unduh profil WireGuard
      </button>
      <button type="button" disabled={loading} onClick={loadConnection}>
        {loading
          ? "Memuat…"
          : connection
            ? "Muat ulang detail VNC"
            : "Tampilkan detail VNC"}
      </button>
      {error && <p role="alert">{error}</p>}
      {connection && !address && (
        <p role="status">
          {connection.vpnReady
            ? "Unduh profil WireGuard untuk mengaktifkan akses sesi ini."
            : "VPN belum tersedia untuk sesi ini. Pilih Main di Web atau mulai ulang sesi setelah VPN server aktif."}
        </p>
      )}
      {address && (
        <div className="viewer-details">
          <p>
            Host VPN: <strong>{connection.external.host}</strong> · Port:{" "}
            <strong>{connection.external.port}</strong>
          </p>
          <p>
            Alamat Viewer: <code>{address}</code>
          </p>
          <button type="button" onClick={() => copy(address, "Alamat Viewer")}>
            Salin alamat
          </button>
          <p>
            Password VNC:{" "}
            {showPassword ? <code>{connection.password}</code> : "••••••••"}
          </p>
          <div className="row">
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? "Sembunyikan password" : "Lihat password"}
            </button>
            <button
              type="button"
              onClick={() => copy(connection.password, "Password VNC")}
            >
              Salin password
            </button>
          </div>
          <p>
            Setelah sesi dimulai ulang, muat lagi detailnya. Gunakan password
            VNC sesi, bukan password akun ZetaVNC.
          </p>
        </div>
      )}
    </details>
  );
}
