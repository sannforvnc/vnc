import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { parseEnv } from "node:util";
import { randomBytes } from "node:crypto";
const read = (file) => readFileSync(file, "utf8");
const defaults = parseEnv(read("deployment/defaults/firebase.env"));
const env = parseEnv(read(".env"));
const [cmd, ...args] = process.argv.slice(2);
const valid = (host) =>
  typeof host === "string" &&
  host.length <= 253 &&
  /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host);
function assert(ok, msg) {
  if (!ok) throw Error(msg);
}
const web = args[0],
  admin = args[1];
function template() {
  assert(valid(web) && valid(admin) && web !== admin, "Hostname tidak valid");
  return read("deployment/nginx/zetavnc.conf")
    .replaceAll("__WEB__", web)
    .replaceAll("__ADMIN__", admin);
}
if (cmd === "update") {
  let content = read(".env");
  function set(k, v) {
    if (env[k] === v) return;
    content = content.replace(
      new RegExp("^[ \\t]*(?:export[ \\t]+)?" + k + "[ \\t]*=.*$", "gm"),
      "",
    );
    content += "\n" + k + "=" + v + "\n";
  }
  for (const [k, v] of Object.entries(defaults))
    if (!env[k] || args[4] === "1") set(k, v);
  if (!env.EMAIL_PEPPER) set("EMAIL_PEPPER", randomBytes(32).toString("hex"));
  if (!env.SMTP2GO_WEBHOOK_SECRET)
    set("SMTP2GO_WEBHOOK_SECRET", randomBytes(32).toString("hex"));
  if (web) {
    template();
    set("PUBLIC_URL", "https://" + web);
    set("ADMIN_HOST", admin);
    set("MAIL_DOMAIN", web.split(".").slice(1).join("."));
    set("MONITOR_VNC_HOST", args[5]);
    set("OLD_WEB", args[2]);
    set("OLD_ADMIN", args[3]);
  }
  writeFileSync(".env", content);
} else if (cmd === "export") {
  assert(
    env.PUBLIC_URL &&
      env.MAIL_DOMAIN &&
      valid(env.ADMIN_HOST) &&
      valid(env.MAIL_DOMAIN),
    "Isi PUBLIC_URL, MAIL_DOMAIN dan ADMIN_HOST",
  );
  assert(/^[^@]+@[^@]+$/.test(env.ADMIN_EMAIL || ""), "Isi ADMIN_EMAIL");
  const host = new URL(env.PUBLIC_URL).hostname;
  assert(
    valid(host) && env.PUBLIC_URL === "https://" + host,
    "PUBLIC_URL tidak valid",
  );
  const values = {
    ...Object.fromEntries(Object.keys(defaults).map((k) => [k, env[k]])),
    WEB_HOST: host,
    ADMIN_HOST: env.ADMIN_HOST,
    MAIL_DOMAIN: env.MAIL_DOMAIN,
    ADMIN_EMAIL: env.ADMIN_EMAIL,
  };
  for (const [k, v] of Object.entries(values)) {
    assert(v && /^[a-zA-Z0-9@_.+:-]+$/.test(v), "Periksa " + k);
    console.log(k + "=" + v);
  }
  assert(
    values.VITE_FIREBASE_PROJECT_ID === values.FIREBASE_PROJECT_ID,
    "ID Firebase berbeda",
  );
} else if (cmd === "check") {
  const js = readdirSync("frontend/dist/assets")
    .filter((f) => f.endsWith(".js"))
    .map((f) => read("frontend/dist/assets/" + f))
    .join("");
  for (const k of Object.keys(defaults))
    assert(env[k] && js.includes(env[k]), "Build tidak memuat " + k);
  assert(!/api-[A-Za-z0-9]{32}/.test(js), "Build mengandung pola rahasia");
} else if (cmd === "template") process.stdout.write(template());
else if (cmd === "vhost") {
  const [, , old, oldAdmin, vnc, cert, priv, days, backup] = args;
  const previous = read(backup + "/zetavnc");
  const marker = previous.match(/# notice-until (\d{10}) (\S+) (\S+)/);
  const until =
    marker && marker[2] === old && marker[3] === web
      ? marker[1]
      : String(Math.floor(Date.now() / 1000) + 86400 * Number(days));
  // nginx map: compare the integer seconds in $msec to the fixed deadline.
  const later = [
    until,
    ...[...until].flatMap((n, i) =>
      n === "9"
        ? []
        : [
            until.slice(0, i) +
              "[" +
              (Number(n) + 1) +
              "-9]" +
              "[0-9]".repeat(9 - i),
          ],
    ),
  ].join("|");
  const blocks = previous.split(/\bserver\s*\{/).slice(1);
  function tls(host) {
    const block = blocks.find(
      (s) =>
        s
          .match(/server_name\s+([^;]+)/)?.[1]
          .split(/\s+/)
          .includes(host) && /ssl_certificate\s/.test(s),
    );
    const pair = ["ssl_certificate", "ssl_certificate_key"].map(
      (k) => block?.match(new RegExp(k + "\\s+([^;\\s]+)"))?.[1],
    );
    assert(pair.every(Boolean), "Sertifikat lama tidak ditemukan: " + host);
    return (
      "ssl_certificate " + pair[0] + "; ssl_certificate_key " + pair[1] + ";"
    );
  }
  function moved(host, target, customer) {
    return `server {
 listen 80; listen [::]:80; listen 443 ssl; listen [::]:443 ssl;
 server_name ${host};
 ${tls(host)}
 location ~ ^/api(?:/|$) { default_type application/json; return 410 '{"moved":true,"url":"https://${target}"}'; }
 location / {
 ${
   customer
     ? `add_header X-Robots-Tag noindex always;
 add_header Cache-Control no-store always;
 if ($zeta_moved) { return 301 https://${target}$request_uri; }
 root /var/www/zetavnc-move;
 try_files /notice.html =404;`
     : "return 302 https://" + target + "$request_uri;"
 }
 }
}\n`;
  }
  const trust = process.env.ZETA_CF_REALIP;
  const site = template()
    .replace(
      "set $zeta_edge 0;",
      trust
        ? trust + "\nreal_ip_header CF-Connecting-IP;\nset $zeta_edge 0;"
        : "set $zeta_edge 0;",
    )
    .replace(
      "listen 80; listen [::]:80;",
      `listen 443 ssl; listen [::]:443 ssl; ssl_certificate ${cert}; ssl_certificate_key ${priv};`,
    );
  process.stdout.write(
    site +
      `
server { listen 80; listen [::]:80; server_name ${web} ${admin}; return 301 https://$host$request_uri; }
# notice-until ${until} ${old} ${web}
map $msec $zeta_moved { default 0; ~^(${later}) 1; }
` +
      moved(old, web, true) +
      moved(oldAdmin, admin, false),
  );
  writeFileSync(
    "/var/www/zetavnc-move/notice.html",
    read("deployment/nginx/moved.html")
      .replaceAll("__WEB__", web)
      .replaceAll("__VNC__", vnc),
  );
}
