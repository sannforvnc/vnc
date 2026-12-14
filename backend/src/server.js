import cookies from "cookie-parser";
import { app, origin, identity, isAdmin } from "./app.js";
import { monitor, sweep, upgrade } from "./runtime.js";
import { query } from "./db.js";
import { reconcile } from "./pay.js";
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
setInterval(async () => {
  try {
    await query("delete from tokens where expires<now()");
    if (process.env.GATEWAY_API_KEY)
      for (const i of await query(
        `select id from invoices where status in ('UNKNOWN','PENDING','CREATING') and created between now()-interval '1 day' and now()-interval '30 seconds' order by random() limit 20`,
      ))
        await reconcile(i.id, null).catch(() =>
          console.error("Rekonsiliasi tertunda", i.id),
        );
  } catch (e) {
    console.error(e.code);
  }
}, 60000);
