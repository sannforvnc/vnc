import nodemailer from "nodemailer";
import { query, check } from "../db.js";
import { seal, unseal } from "../vps/crypto.js";
export async function key() {
  const [row] = await query("select api_key from email_settings");
  return row.api_key
    ? unseal(row.api_key, "smtp2go")
    : process.env.SMTP2GO_API_KEY;
}
async function post(apiKey, path, payload = {}) {
  const response = await fetch("https://api.smtp2go.com/v3/" + path, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      "Content-Type": "application/json",
      "X-Smtp2go-Api-Key": apiKey,
    },
    body: JSON.stringify(payload),
  });
  const { data } = await response.json().catch(() => ({}));
  if (response.ok && data && !data.error && !data.failed) return data;
  const limited =
    response.status === 429 ||
    /rate.?limit|quota|sending limit/i.test(
      String(data?.error) + data?.error_code,
    );
  throw Object.assign(Error("SMTP2GO"), {
    limited,
    delay: Number(response.headers.get("retry-after")) || 60,
    permanent: !limited && response.status < 500,
  });
}
export async function senderDomain(apiKey, domain) {
  const result = await post(apiKey, "domain/view", { domain });
  return result.domains.find((x) => x.domain.fulldomain === domain);
}
export async function validate(apiKey, domain) {
  check(/^api-[a-zA-Z0-9]{32}$/.test(apiKey), "Format kunci SMTP2GO salah");
  const permissions = await post(apiKey, "api_keys/permissions").catch(
    () => null,
  );
  check(
    Array.isArray(permissions) && permissions.includes("/email/send"),
    "Kunci ditolak, API tidak terjangkau atau izin Emails kurang",
  );
  if (!permissions.includes("/domain/view"))
    return "belum diketahui (izin domain/view tidak ada)";
  const record = await senderDomain(apiKey, domain);
  check(
    record?.domain.dkim_verified && record.domain.rpath_verified,
    "Domain pengirim belum terverifikasi",
  );
  return "ya";
}
export async function saveKey(value) {
  await query("update email_settings set api_key=$1", [seal(value, "smtp2go")]);
}
export async function send(apiKey, mail) {
  try {
    const data = await post(apiKey, "email/send", mail);
    return data.email_id || data.emails?.[0]?.email_id;
  } catch (e) {
    const { SMTP2GO_USER: user, SMTP2GO_PASSWORD: pass } = process.env;
    if (e.permanent || e.limited || !user || !pass) throw e;
    const transport = nodemailer.createTransport({
      host: "mail.smtp2go.com",
      port: 2525,
      requireTLS: true,
      auth: { user, pass },
      connectionTimeout: 8000,
      socketTimeout: 15000,
    });
    const result = await transport.sendMail({
      from: mail.sender,
      to: mail.to,
      subject: mail.subject,
      text: mail.text_body,
      html: mail.html_body,
      headers: Object.fromEntries(
        mail.custom_headers.map((h) => [h.header, h.value]),
      ),
    });
    return result.messageId;
  }
}
