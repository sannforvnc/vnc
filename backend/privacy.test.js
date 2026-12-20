import test from "node:test";
import assert from "node:assert/strict";
import { publicServer, publicOffer, planLabel } from "./src/vps/public.js";
import { publicRegion } from "./src/catalog.js";

test("customer DTOs exclude host and provider details", () => {
  const secret = {
    id: "12345678-1234-1234-1234-123456789abc",
    name: "2 GB · 1 vCPU",
    ip: "192.0.2.123",
    provider: "provider",
    ram_mb: 2048,
    vcpu: 1,
    disk_gb: 25,
    load: 1,
    uptime: 100,
  };
  const forbidden = [
    "ip",
    "provider",
    "ram_mb",
    "vcpu",
    "disk_gb",
    "load",
    "uptime",
  ];
  const output = [
    publicServer(secret),
    publicOffer({ ...secret, region: "region", image: "image" }),
    publicRegion({ ...secret, status: "Online", gameNetwork: true }),
  ];
  for (const item of output) {
    for (const key of forbidden) assert.equal(Object.hasOwn(item, key), false);
    assert.equal(JSON.stringify(item).includes(secret.ip), false);
  }
  assert.equal(planLabel(secret.name), "Paket VPS");
  assert.equal(planLabel("Paket Unggulan"), "Paket Unggulan");
});
