import cookies from "cookie-parser";
import { app, origin, identity, isAdmin } from "./app.js";
import { monitor, sweep, upgrade } from "./runtime.js";
import { query } from "./db.js";
import { startPaymentPolling } from "./payment-poller.js";
await sweep();
setInterval(
  () => monitor().catch((e) => console.error("Monitor", e.code)),
  30000,
);
const server = app.listen(
  Number(process.env.PORT || 3000),
  process.env.BIND || "127.0.0.1",
);
upgrade(server, async (req) => {
  origin(req);
  if (isAdmin(req)) throw Error();
  cookies()(req, {}, () => {});
  return identity(req);
});
setInterval(() => sweep().catch(console.error), 10000);
startPaymentPolling();
setInterval(async () => {
  try {
    await query("delete from tokens where expires<now()");
  } catch (e) {
    console.error(e.code);
  }
}, 60000);
