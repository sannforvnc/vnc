import { execFileSync } from "node:child_process";
import { failure } from "./http.js";
function init(password) {
  const hash = password
    ? execFileSync("openssl", ["passwd", "-6", "-stdin"], {
        input: password + "\n",
        encoding: "utf8",
      }).trim()
    : null;
  return `#!/bin/bash
set -eu
install -d /etc/ssh/sshd_config.d
cfg=/etc/ssh/sshd_config.d/00-zetavnc.conf
printf 'PasswordAuthentication no\\nKbdInteractiveAuthentication no\\n' > "$cfg"
sshd -t && systemctl reload ssh
${
  hash
    ? `export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y fail2ban
printf '[sshd]\\nenabled = true\\nmaxretry = 5\\nbantime = 3600\\n' >/etc/fail2ban/jail.d/zetavnc.local
systemctl enable --now fail2ban
systemctl restart fail2ban
fail2ban-client status sshd
usermod -p '${hash}' zeta
sed -i 's/^PasswordAuthentication no/PasswordAuthentication yes/' "$cfg"
sshd -t && systemctl reload ssh`
    : ""
}`;
}
const enc = encodeURIComponent;
export function normalize(s) {
  if (!s.id) throw failure("respons");
  return {
    id: s.id,
    hostname: s.hostname,
    slug: s.size,
    tags: Array.isArray(s.tags) ? s.tags : [],
    ip: s.public_ip,
    status:
      {
        ACTIVE: "active",
        BUILDING: "building",
        SHUTOFF: "stopped",
        STOPPED: "stopped",
        ERROR: "error",
        DELETED: "deleted",
      }[s.status] || "unknown",
  };
}
export function compute(call, http) {
  const endpoint = (id) => "instances/" + enc(id);
  const run = (suffix, method) => (id, r, body) =>
    call(endpoint(id) + suffix, r, method, body);
  return {
    async listByTag(r, tag) {
      const result = [];
      for (let page = 1; page <= 100; page++) {
        const params = new URLSearchParams({ region: r, page, per_page: 100 });
        if (tag) params.set("tags", tag);
        const d = await http("instances?" + params);
        if (!Array.isArray(d.items) || !Number.isInteger(d.pages))
          throw failure("katalog");
        result.push(
          ...d.items.map(normalize).filter((s) => !tag || s.tags.includes(tag)),
        );
        if (page >= d.pages) return result;
      }
      throw failure("paginasi");
    },
    async firewall(r, name, network_id, web = false) {
      const f = "vpc/firewalls";
      const existing = (await call(f, r)).find(
        (x) => x.name === name && x.network_id === network_id,
      );
      const { id } =
        existing ||
        (await call(f, r, "POST", {
          name,
          network_id,
          region: r,
          create_default_rules: false,
        }));
      if (!id) throw failure("firewall");
      const path = f + "/" + enc(id) + "/rules";
      const rules = await call(path, r);
      const wanted = [
        ["ingress", "tcp", 22, 22],
        ...(web
          ? [
              ["ingress", "tcp", 80, 80],
              ["ingress", "tcp", 443, 443],
            ]
          : []),
        ["egress", "udp", 1, 65535],
        ...[
          [1, 24],
          [26, 464],
          [466, 586],
          [588, 65535],
        ].map((p) => ["egress", "tcp", ...p]),
      ];
      const matches = (a, [d, p, start, end]) =>
        a.direction === d &&
        a.protocol === p &&
        +a.start_port === start &&
        +(a.end_port || a.start_port) === end &&
        a.action === "allow";
      if (rules.some((a) => !wanted.some((w) => matches(a, w))))
        throw failure("aturan tidak sesuai");
      for (const w of wanted) {
        const [direction, protocol, start_port, end_port] = w;
        if (!rules.some((a) => matches(a, w)))
          await call(path, r, "POST", {
            region: r,
            direction,
            protocol,
            start_port,
            end_port,
            action: "allow",
            cidr: "0.0.0.0/0",
          });
      }
      return id;
    },
    async preset(id, r, mode) {
      const path = `vpc/firewalls/${enc(id)}/rules`,
        rules = await call(path, r);
      const ports = mode === "web" ? [80, 443] : mode === "rdp" ? [3389] : [];
      const managed = rules.filter(
        (x) =>
          x.direction === "ingress" &&
          x.protocol === "tcp" &&
          [80, 443, 3389].includes(+x.start_port) &&
          +x.start_port === +x.end_port &&
          x.action === "allow",
      );
      for (const rule of managed)
        if (!ports.includes(+rule.start_port))
          await call(path + "/" + enc(rule.id), r, "DELETE");
      for (const port of ports)
        if (!managed.some((x) => +x.start_port === port))
          await call(path, r, "POST", {
            region: r,
            direction: "ingress",
            protocol: "tcp",
            start_port: port,
            end_port: port,
            action: "allow",
            cidr: "0.0.0.0/0",
          });
    },
    async sshKey(r, name, public_key) {
      const keys = await call("sshkeys", r);
      const s =
        keys.find((k) => k.name === name) ||
        (await call("sshkeys", r, "POST", { name, public_key }));
      if (!s.id) throw failure("ssh");
      return s.id;
    },
    async createServer(o, password) {
      return normalize(
        await call("instances", o.region, "POST", {
          hostname:
            "vps-" +
            o.id.replaceAll("-", "").slice(0, 12) +
            "." +
            new URL(process.env.PUBLIC_URL).hostname,
          size: o.slug,
          network_id: o.network,
          template_id: o.image,
          region: o.region,
          public_ip: "create",
          initial_user: "zeta",
          ssh_key_id: o.ssh_key_id || undefined,
          firewall_id: o.firewall_id,
          tags: o.tag,
          script: init(password),
        }),
      );
    },
    getServer: async (id, r) => normalize(await call(endpoint(id), r)),
    powerOn: run("/start", "PUT"),
    powerOff: run("/stop", "PUT"),
    reboot: run("/soft_reboots", "POST"),
    hard: run("/hard_reboots", "POST"),
    recovery: run("/recovery", "PUT"),
    normal: run("/recovery", "DELETE"),
    recoveryStatus: run("/recovery", "GET"),
    tags: run("/tags", "PUT"),
    update: run("", "PUT"),
    resize: run("/resize", "PUT"),
    setFirewall: run("/firewall", "PUT"),
    delete: run("", "DELETE"),
    removeFirewall: (id, r) => call("vpc/firewalls/" + enc(id), r, "DELETE"),
    removeKey: (id, r) => call("sshkeys/" + enc(id), r, "DELETE"),
  };
}
