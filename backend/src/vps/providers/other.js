import { client, failure } from "./http.js";
// Sales remain disabled until a region can supply verified capacity and a restrictive firewall.
const definitions = {
  digitalocean: [
    "https://api.digitalocean.com/v2/",
    "regions",
    "sizes",
    "images?type=distribution",
    "droplets",
    "droplet",
    (x) => ({
      name: x.tag,
      region: x.region,
      size: x.slug,
      image: x.image,
      ssh_keys: [x.ssh_key_id],
      tags: [x.tag],
      user_data: x.init,
      vpc_uuid: x.network,
    }),
  ],
  linode: [
    "https://api.linode.com/v4/",
    "regions",
    "linode/types",
    "images",
    "linode/instances",
    "",
    (x) => ({
      label: x.tag,
      region: x.region,
      type: x.slug,
      image: x.image,
      authorized_keys: [x.login_key],
      tags: [x.tag],
      firewall_id: +x.firewall_id,
      metadata: { user_data: Buffer.from(x.init).toString("base64") },
    }),
  ],
  vultr: [
    "https://api.vultr.com/v2/",
    "regions",
    "plans",
    "os",
    "instances",
    "instance",
    (x) => ({
      label: x.tag,
      hostname: x.tag,
      region: x.region,
      plan: x.slug,
      os_id: +x.image,
      sshkey_id: [x.ssh_key_id],
      firewall_group_id: x.firewall_id,
      tags: [x.tag],
      user_data: Buffer.from(x.init).toString("base64"),
    }),
  ],
  hetzner: [
    "https://api.hetzner.cloud/v1/",
    "locations",
    "server_types",
    "images",
    "servers",
    "server",
    (x) => ({
      name: x.tag,
      location: x.region,
      server_type: x.slug,
      image: x.image,
      ssh_keys: [+x.ssh_key_id],
      user_data: x.init,
      firewalls: [{ firewall: +x.firewall_id }],
      labels: { order: x.tag },
      start_after_create: true,
    }),
  ],
};
export const names = ["civo", ...Object.keys(definitions), "lightsail"];
function server(x) {
  if (!x?.id) throw failure("respons");
  return {
    id: String(x.id),
    ip:
      x.main_ip ||
      x.public_net?.ipv4?.ip ||
      x.ipv4?.[0] ||
      x.networks?.v4?.find((n) => n.type === "public")?.ip,
    tags: x.tags || [x.labels?.order],
    status:
      {
        running: "active",
        active: "active",
        off: "stopped",
        offline: "stopped",
        new: "building",
        pending: "building",
        initializing: "building",
        provisioning: "building",
        failed: "error",
      }[x.status] || "unknown",
  };
}
export function other(a, token, transport) {
  if (a.provider === "lightsail")
    return lightsail(a, JSON.parse(token), transport);
  const [base, regions, sizes, images, path, key, create] =
      definitions[a.provider],
    http = client(
      a.provider + ":" + a.id,
      base,
      { Authorization: "Bearer " + token },
      transport,
    );
  const list = async (route) => {
    const data = await http(route);
    const items = data.data || data[route.split("?")[0]];
    if (!Array.isArray(items)) throw failure("respons");
    return items;
  };
  const listRegions = async () =>
    (await list(regions)).map((x) => ({
      code: String(
        x.slug || (x.name && a.provider === "hetzner" && x.name) || x.id,
      ),
      name: x.name || x.label || x.city || x.id,
      available: x.available !== false,
    }));
  const action = (doName, linode, vultr, hetzner) => (id) => {
    const p = path + "/" + encodeURIComponent(id);
    switch (a.provider) {
      case "digitalocean":
        return http(p + "/actions", "POST", { type: doName });
      case "linode":
        return http(p + "/" + linode, "POST");
      case "vultr":
        return http(p + "/" + vultr, "POST");
      case "hetzner":
        return http(p + "/actions/" + hetzner, "POST");
    }
  };
  return {
    listRegions,
    validateCredentials: async () => ({
      regions: await listRegions(),
      quota: {},
    }),
    listSizes: () => list(sizes),
    listImages: () => list(images),
    getCapacity: async () => {
      throw failure("kuota belum terverifikasi");
    },
    async createServer(x) {
      if (
        !x.firewall_id ||
        !x.init ||
        !(a.provider === "linode" ? x.login_key : x.ssh_key_id)
      )
        throw failure("konfigurasi");
      const data = await http(path, "POST", create(x));
      return server(key ? data[key] : data);
    },
    async getServer(id) {
      const d = await http(path + "/" + encodeURIComponent(id));
      return server(key ? d[key] : d);
    },
    async listByTag(_, tag) {
      return (await list(path)).map(server).filter((x) => x.tags.includes(tag));
    },
    powerOn: action("power_on", "boot", "start", "poweron"),
    powerOff: action("power_off", "shutdown", "halt", "poweroff"),
    reboot: action("reboot", "reboot", "reboot", "reboot"),
    delete: (id) => http(path + "/" + encodeURIComponent(id), "DELETE"),
  };
}
function lightsail(a, credentials, send) {
  const region = a.regions[0];
  if (!/^[a-z]{2}-[a-z]+-\d$/.test(region)) throw failure("region");
  let sdk;
  async function call(op, input = {}) {
    try {
      const aws = await import("@aws-sdk/client-lightsail");
      sdk ??= new aws.LightsailClient({
        region,
        credentials,
        maxAttempts: 1,
        endpoint: `https://lightsail.${region}.amazonaws.com`,
      });
      const cmd = new aws[op + "Command"](input);
      return await (send
        ? send(cmd)
        : sdk.send(cmd, { abortSignal: AbortSignal.timeout(9000) }));
    } catch {
      throw failure("layanan Lightsail");
    }
  }
  const listRegions = async () =>
    (await call("GetRegions", { includeAvailabilityZones: true })).regions.map(
      (x) => ({ code: x.name, name: x.displayName }),
    );
  const action = (op) => (instanceName) => call(op, { instanceName });
  return {
    listRegions,
    validateCredentials: async () => ({
      regions: await listRegions(),
      quota: {},
    }),
    listSizes: async () => (await call("GetBundles")).bundles,
    listImages: async () => (await call("GetBlueprints")).blueprints,
    getCapacity: async () => {
      throw failure("kuota belum terverifikasi");
    },
    createServer: (x) =>
      call("CreateInstances", {
        instanceNames: [x.tag],
        availabilityZone: x.zone,
        bundleId: x.slug,
        blueprintId: x.image,
        keyPairName: x.ssh_key_id,
        userData: x.init,
        tags: [{ key: "order", value: x.tag }],
      }),
    getServer: action("GetInstance"),
    powerOn: action("StartInstance"),
    powerOff: action("StopInstance"),
    reboot: action("RebootInstance"),
    delete: action("DeleteInstance"),
    listByTag: async (_, tag) =>
      (await call("GetInstances")).instances.filter((x) =>
        x.tags?.some((t) => t.key === "order" && t.value === tag),
      ),
  };
}
