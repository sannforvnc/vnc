import { createHash } from "node:crypto";
export const forbidden =
  /civo|digitalocean|linode|amazon web services|\baws\b|vultr|hetzner|azure|lightsail|\b(?:LON|NYC|FRA|PHX|MUM|SIN|SYD|TKY|BLR|SFO|AMS|SGP)\d+\b|\bg\d+\.[\w.-]+|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/i;
export const label = (value, fallback) =>
  value && !forbidden.test(value) ? value : fallback;
export const planLabel = (value, fallback = "Paket VPS") =>
  /\b(?:\d+\s*(?:gb|mb|tb|v?cpu|cores?)|ram|disk)\b/i.test(value || "")
    ? fallback
    : label(value, fallback);
export const alias = (kind, value) =>
  kind +
  "_" +
  createHash("sha256")
    .update(kind + ":" + value)
    .digest("hex")
    .slice(0, 24);
export const publicId = (id) => "vps_" + id.replaceAll("-", "");
export const internal = (id) =>
  typeof id === "string"
    ? id.replace(/^vps_(\w{8})(\w{4})(\w{4})(\w{4})(\w{12})$/, "$1-$2-$3-$4-$5")
    : id;
export function publicOffer({ plan, price, region, location, image, os }) {
  return {
    plan,
    price,
    region: alias("loc", region),
    location: label(location, "Lokasi cloud"),
    image: alias("os", image),
    os: label(os, "Linux"),
  };
}
export function publicServer(o) {
  return {
    id: publicId(o.id),
    hostname: "vps-" + o.id.replaceAll("-", "").slice(0, 12),
    state: o.state,
    status: o.status,
    source: o.source,
    name: planLabel(o.name),
    location: label(o.location, "Lokasi cloud"),
    os: label(o.os, "Sistem operasi"),
    username: o.username,
    created: o.created,
    ready: o.ready,
    expires: o.expires,
    invoice: o.invoice,
    has_password: o.has_password,
    revealed: o.revealed,
    ssh_checked: o.ssh_checked,
    ssh_reachable: o.ssh_reachable,
    price: o.price,
    current_price: o.current_price,
    unit: o.unit,
    renewable: o.renewable,
    busy: o.busy,
    recovery: o.recovery,
    history: o.history,
  };
}
