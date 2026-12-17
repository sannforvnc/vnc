let script;
export async function challenge(route, body) {
  if (
    ![
      "login",
      "register",
      "purchase",
      "wallet/topup",
      "wallet/buy",
      "verify-email",
      "forgot-password",
      "reset-password",
      "request-login-code",
      "login-code",
      "resend-verification",
      "auth/google",
      "account/change",
      "voucher",
      "vps/renew",
      "account-order",
    ].includes(route)
  )
    return body;
  const { site } = await (await fetch("/api/challenge")).json();
  if (!site) return body;
  script ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.onload = resolve;
    s.onerror = () => {
      script = null;
      reject(Error("Verifikasi gagal dimuat"));
    };
    document.head.append(s);
  });
  await script;
  const d = document.createElement("dialog"),
    box = document.createElement("div"),
    cancel = document.createElement("button");
  cancel.textContent = "Batal";
  d.append(box, cancel);
  document.body.append(d);
  d.showModal();
  let id;
  try {
    return {
      ...body,
      challenge: await new Promise((resolve, reject) => {
        const fail = () =>
          reject(Error("Verifikasi dibatalkan atau kedaluwarsa"));
        cancel.onclick = fail;
        d.oncancel = fail;
        id = window.turnstile.render(box, {
          sitekey: site,
          action: route.replaceAll("/", "_"),
          size: "compact",
          callback: resolve,
          "error-callback": fail,
          "expired-callback": fail,
        });
      }),
    };
  } finally {
    if (id) window.turnstile.remove(id);
    d.remove();
  }
}
