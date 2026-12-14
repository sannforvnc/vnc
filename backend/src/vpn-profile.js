import { createConnection } from "node:net";
import { check } from "./db.js";

export async function provisionVpn(uid, path = "/run/zetavnc-vpn.sock") {
  check(Number.isInteger(uid) && uid > 0 && uid <= 2147483647);
  try {
    return await new Promise((resolve, reject) => {
      const socket = createConnection(path, () => socket.write(uid + "\n"));
      let text = "";
      socket.setEncoding("utf8");
      const deadline = setTimeout(() => socket.destroy(Error("VPN timeout")), 12000);
      socket.on("close", () => clearTimeout(deadline));
      socket.on("error", reject);
      socket.on("data", (chunk) => {
        text += chunk;
        if (text.length > 2048) socket.destroy(Error("Invalid VPN profile"));
      });
      socket.on("end", () => {
        if (text.startsWith("[Interface]\n") && text.includes("\n[Peer]\n"))
          resolve(text);
        else reject(Error("No profile"));
      });
    });
  } catch {
    check(false, "Profil WireGuard tidak tersedia. Jika VPN sudah dikelola admin, gunakan profil yang lama.", 503);
  }
}
