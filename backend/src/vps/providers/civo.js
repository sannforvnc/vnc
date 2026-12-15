import { compute } from "./compute.js";
import { client, failure } from "./http.js";
export function civo(id, token, transport) {
  const http = client(
    "civo:" + id,
    "https://api.civo.com/v2/",
    { Authorization: "bearer " + token },
    transport,
  );
  const call = (path, region, method, body) =>
    http(path + "?" + new URLSearchParams({ region }), method, body);
  const getCapacity = async (region) => {
    const q = await call("quota", region);
    const result = {};
    for (const key of ["instance_count", "cpu_core", "ram_mb", "disk_gb"]) {
      const limit = q[key + "_limit"],
        used = q[key + "_usage"];
      if (!Number.isFinite(limit) || !Number.isFinite(used))
        throw failure("kuota tidak diketahui");
      result[key] = Math.max(0, limit - used);
    }
    return result;
  };
  const listRegions = async () =>
    (await http("regions"))
      .filter((r) => r.features?.iaas === true)
      .map((r) => ({
        code: r.code,
        name: r.name,
        country: r.country_name,
        available: r.out_of_capacity === false,
      }));
  return {
    ...compute(call, http),
    getCapacity,
    listRegions,
    validateCredentials: async () => {
      const regions = await listRegions();
      if (!regions.length) throw failure("region kosong");
      return { regions, quota: await getCapacity(regions[0].code) };
    },
    listSizes: async () =>
      (await http("sizes"))
        .filter((s) => s.selectable === true)
        .map((s) => ({
          slug: s.name,
          ram: s.ram_mb,
          cpu: s.cpu_cores,
          disk: s.disk_gb,
        })),
    listImages: async (r) =>
      (await call("disk_images", r))
        .filter((i) => i.state === "available" && i.distribution === "ubuntu")
        .map((i) => ({ image: i.id, name: "Ubuntu " + i.version })),
    network: async (r) =>
      (await call("networks", r)).find(
        (n) => n.default === true || n.default === "true",
      )?.id,
  };
}
