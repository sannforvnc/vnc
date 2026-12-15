import { BlockList, isIPv4, createConnection } from "node:net";
// Only check the fixed SSH service on the public IPv4 assigned to this order.
const reserved = new BlockList();
for (const cidr of [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/3",
]) {
  const [ip, prefix] = cidr.split("/");
  reserved.addSubnet(ip, +prefix);
}
export async function activation(order, remote) {
  const host = remote.ip;
  if (
    !isIPv4(host) ||
    reserved.check(host) ||
    host !== order.address ||
    remote.id !== order.remote_id ||
    remote.status !== "active" ||
    !remote.tags.includes(order.tag)
  )
    return null;
  return new Promise((resolve) => {
    const socket = createConnection({ host, port: 22, timeout: 2500 });
    function finish(ok) {
      socket.destroy();
      resolve(ok);
    }
    socket
      .once("connect", () => finish(true))
      .once("timeout", () => finish(false))
      .once("error", () => finish(false));
  });
}
