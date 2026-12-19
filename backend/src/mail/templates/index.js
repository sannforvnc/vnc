export const prefs = {
  reminder: "reminders",
  receipt: "receipts",
  vps: "servers",
  vps_action: "servers",
  announcement: "announcements",
};
const titles = {
  verify: ["Kode verifikasi Zeta VNC kamu", "Verify your Zeta VNC email"],
  login: ["Kode masuk Zeta VNC", "Your Zeta VNC login code"],
  reset: ["Atur ulang kata sandi Zeta VNC", "Reset your Zeta VNC password"],
  existing: [
    "Akun sudah ada. Masuk atau atur ulang kata sandi.",
    "Account already exists. Sign in or reset your password.",
  ],
  welcome: ["Selamat datang di Zeta VNC", "Welcome to Zeta VNC"],
  changed: ["Kata sandi telah diubah", "Your password was changed"],
  device: ["Perangkat baru masuk ke akunmu", "New device signed in"],
  reminder: ["Masa aktif paket Zeta VNC", "Zeta VNC subscription expiry"],
  receipt: ["Kuitansi pembayaran", "Payment receipt"],
  vps_action: ["Pembaruan VPS", "VPS update"],
  vps: ["VPS kamu sudah siap", "Your VPS is ready"],
  announcement: ["Pengumuman Zeta VNC", "Zeta VNC announcement"],
};
const escape = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function render(
  { email, name, kind, detail = "", lang, code, link },
  now = new Date(),
) {
  const en = lang === "en",
    t = (id, english) => (en ? english : id),
    h = (now.getUTCHours() + 7) % 24;
  const greeting =
    t(
      "Selamat " +
        (h < 4 || h >= 18
          ? "malam"
          : h < 11
            ? "pagi"
            : h < 15
              ? "siang"
              : "sore"),
      h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening",
    ) +
    ", " +
    name +
    "!";
  const title = t(...titles[kind]),
    info = !!prefs[kind],
    reset = kind === "reset";
  const domain = process.env.MAIL_DOMAIN,
    base = process.env.PUBLIC_URL;
  const sender = reset
    ? "Zeta VNC Support <support@" + domain + ">"
    : info
      ? "Zeta VNC Info <info@" + domain + ">"
      : "Zeta VNC <no-reply@" + domain + ">";
  const action =
    kind === "reminder"
      ? t("Perpanjang", "Renew")
      : reset
        ? t("Ubah sandi", "Reset password")
        : t("Buka Zeta VNC", "Open Zeta VNC");
  const dest =
    link ||
    base +
      ({
        reminder: "/packages",
        receipt: "/payments",
        vps: "/my-vps",
        vps_action: "/my-vps",
        device: "/profile",
      }[kind] || "/login");
  const note = code
    ? t(
        "Berlaku 10 menit. Jangan bagikan kode ini, kami tidak pernah memintanya. Jika bukan kamu, abaikan email ini.",
        "Valid for 10 minutes. Never share this code. We will never ask for it. Ignore this email if you did not request it.",
      ) +
      (link
        ? t(" Tautan berlaku 30 menit.", " Link expires in 30 minutes.")
        : "")
    : info
      ? t(
          "Atur preferensi email di Pengaturan.",
          "Manage email preferences in Settings.",
        )
      : t(
          "Jika ada aktivitas yang tidak kamu kenali, hubungi bantuan.",
          "Contact support for unrecognized activity.",
        );
  const icon =
    { reminder: "clock", vps: "vps", reset: "reset", receipt: "receipt" }[
      kind
    ] || "verify";
  const links = [
    [t("Bantuan", "Support"), "/support"],
    ["Status", "/status"],
    [t("Syarat", "Terms"), "/vps#syarat"],
    [base, "/"],
  ];
  if (info) links.push([t("Preferensi", "Preferences"), "/profile"]);
  const body =
    kind === "reminder"
      ? t("Berlaku sampai ", "Expires ") +
        new Date(detail).toLocaleString(en ? "en-GB" : "id-ID", {
          timeZone: "Asia/Jakarta",
        }) +
        " WIB"
      : detail;
  return {
    sender,
    to: [email],
    subject: title + (code ? ": " + code : ""),
    inlines: [],
    fastaccept: false,
    custom_headers: reset
      ? [{ header: "Reply-To", value: "support@" + domain }]
      : info
        ? [
            {
              header: "List-Unsubscribe",
              value: "<mailto:info@" + domain + "?subject=unsubscribe>",
            },
          ]
        : [],
    text_body: [
      greeting,
      title,
      body,
      code,
      note,
      action + " " + dest,
      ...links.map(([a, u]) => a + " " + base + u),
    ]
      .filter(Boolean)
      .join("\n\n"),
    html_body: `<!doctype html><html lang="${en ? "en" : "id"}"><head><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><style>@media(prefers-color-scheme:dark){body,td{background:#211c34!important;color:#faf7ff!important}a{color:#d7caff!important}}</style></head>
<body style="margin:0;background:#fff7ed;font:16px/1.55 Arial,sans-serif;color:#291c45"><span style="display:none">${escape(title)}</span>
<table role="presentation" align="center" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;table-layout:fixed;background:white"><tr><td>
<img src="${base}/email/banner-v1.png" width="600" height="80" style="width:100%;height:auto" alt="Zeta VNC"></td></tr>
<tr><td style="padding:24px;overflow-wrap:anywhere"><img src="${base}/email/${icon}-v1.png" width="48" height="48" alt="${escape(title)}">
<p>${escape(greeting)}</p><h2>${escape(title)}</h2>${escape(body)}
${code ? '<p style="background:#efeaff;color:#31195b;font:bold 34px monospace;letter-spacing:5px;padding:18px;text-align:center">' + code + "</p>" : ""}
<p>${escape(note)}</p><a style="display:inline-block;color:white;padding:12px 20px;background:#603bb9;border-radius:12px" href="${escape(dest)}">${action}</a>
<p style="font-size:13px">${links.map(([label, path]) => '<a href="' + base + path + '">' + label + "</a>").join(" · ")}</p></td></tr></table></body></html>`,
  };
}
