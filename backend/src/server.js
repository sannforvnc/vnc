import { googleEnabled } from "./auth.js";
import { startMail } from "./mail/queue.js";
import { sample } from "./catalog.js";
import { startVps } from "./vps/worker.js";
import cookies from "cookie-parser";
import { app, origin, identity } from "./app.js";
import { monitor, sweep, upgrade } from "./runtime.js";
import { query } from "./db.js";
import { startPaymentPolling } from "./payment-poller.js";
import { upgradeWorkers } from "./regions.js";
import { networkReady } from "./egress.js";
if (!process.env.ADMIN_HOST?.trim())
  throw Error("ADMIN_HOST wajib diisi di .env");
if (!googleEnabled())
  console.warn("Firebase belum lengkap: login Google tidak tersedia");
await networkReady();
await sweep();
setInterval(
  () => monitor().catch((e) => console.error("Monitor", e.code)),
  30000,
);
const server = app.listen(
  Number(process.env.PORT || 3000),
  process.env.BIND || "127.0.0.1",
);
upgradeWorkers(server);
upgrade(server, async (req) => {
  origin(req);
  cookies()(req, {}, () => {});
  return identity(req);
});
setInterval(() => sweep().catch(console.error), 10000);
startPaymentPolling();
startVps();
startMail();
setInterval(
  () => sample().catch((e) => console.error("Sampel region", e.code)),
  60000,
);
setInterval(async () => {
  try {
    await query(
      "delete from login_limits where updated<now()-interval '1 hour'",
    );
    await query(
      "delete from factors where not enabled and created<now()-interval '10 minutes'",
    );

    await query("delete from tokens where expires<now()");
    await query("delete from session_vnc_ips where expires<=now()");
    await query(
      "delete from user_vnc_ips p where expires<=now() or not exists(select 1 from session_vnc_ips j where j.ip_id=p.id)",
    );
  } catch (e) {
    console.error(e.code);
  }
}, 60000);
