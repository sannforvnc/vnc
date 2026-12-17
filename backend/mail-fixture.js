import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
process.env.EMAIL_PEPPER = randomBytes(32).toString("hex");
process.env.PUBLIC_URL = "https://customer.test";
process.env.MAIL_DOMAIN = "example.net";
process.env.ADMIN_HOST = "admin.test";
process.env.SMTP2GO_API_KEY = "fixture";
export async function mailbox(email) {
  const { deliver } = await import("./src/mail/queue.js");
  const original = global.fetch;
  let mail;
  try {
    global.fetch = async (url, options) => {
      assert.equal(url, "https://api.smtp2go.com/v3/email/send");
      const item = JSON.parse(options.body);
      if (item.to[0] === email && item.subject.match(/: \d{6}$/)) mail = item;
      return Response.json({ data: { succeeded: 1, email_id: "test-id" } });
    };
    for (let i = 0; i < 12 && !mail; i++) await deliver();
    assert(mail, "No queued code");
    return { mail, code: mail.subject.slice(-6) };
  } finally {
    global.fetch = original;
  }
}
export async function confirm(post, email) {
  const { code } = await mailbox(email);
  await post("verify-email", { email, code }).expect(200);
}
