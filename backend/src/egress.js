import { createConnection } from "node:net";

// A root-owned systemd socket only attests the installed policy. No request data.
export function verifyEgress(path = "/run/zeta-egress.sock") {
  return new Promise((resolve) => {
    const socket = createConnection(path);
    let reply = "";
    const finish = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 3000);
    socket.on("data", (b) => {
      reply += b;
      if (reply.length > 3) finish(false);
    });
    socket.once("error", () => finish(false));
    socket.once("end", () => finish(reply === "OK\n"));
    socket.once("close", () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}
export async function networkReady(
  mode = process.env.GAME_NETWORK,
  verify = verifyEgress,
) {
  if (mode !== "restricted") return false;
  if (await verify().catch(() => false)) return true;
  console.warn(
    "GAME_NETWORK=restricted: bridge zeta-game atau aturan egress tidak terverifikasi. Fallback --network none.",
  );
  return false;
}

export function observeOutput(item) {
  let tail = "";
  return (chunk) => {
    const text = tail + chunk.toString();
    tail = text.slice(-4096);
    if (text.includes("ZETA_EGRESS_OFFLINE")) item.onlineAllowed = false;
    if (
      /Couldn't load jar|Error Running Jar|Problem Constructing .* class:|Can't Find startApp Method/.test(
        text,
      )
    )
      item.gameFailed = true;
    if (
      /ZETA_CONNECTION_FAILED|ConnectException|Connection refused|SocketException|UnknownHostException|Network is unreachable|No route to host/i.test(
        text,
      )
    )
      item.networkFailed = true;
    if (
      /NoSuchMethodError.*javax[./]microedition[./]io[./]Connector|Faked (?:Data)?InputStream(?: for |: )(?:http|socket):/i.test(
        text,
      )
    )
      item.connectorFailed = true;
  };
}
export function diagnosis(item) {
  if (!item) return null;
  if (item.connectorFailed)
    return "FreeJ2ME versi ini belum mendukung koneksi HTTP/socket MIDlet.";
  if (item.networkFailed && item.onlineAllowed)
    return "Game tidak bisa menjangkau server. Periksa DNS, alamat, atau layanan game.";
  if (item.networkFailed || (item.requested && !item.onlineAllowed))
    return "Game belum diizinkan memakai jaringan. Periksa izin template dan aturan jaringan di region ini.";
  return null;
}
