"""Exercise the actual migration preflight with synthetic DNS, NICs and NAT."""
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "deployment/scripts/change-domain.sh"
WEB, ADMIN = "web.test", "admin.test"

PRELOAD = r'''
import {readFileSync,appendFileSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import dns from 'node:dns/promises';
import os from 'node:os';
import cp from 'node:child_process';
const fixture=JSON.parse(readFileSync(process.env.DNS_TEST_FIXTURE,'utf8'));
for(const [fn,key] of [['resolve4','v4'],['resolve6','v6']])
  dns[fn]=async(host)=>{
    const ips=fixture.dns[host]?.[key]||[];
    if(!ips.length)throw Object.assign(new Error('no data'),{code:'ENODATA'});
    return ips;
  };
os.networkInterfaces=()=>({eth0:fixture.interfaces});
cp.execFileSync=(bin,args,opts)=>{
  appendFileSync(process.env.DNS_TEST_LOG,JSON.stringify({bin,args,env:opts.env})+'\n');
  const output=fixture.providers[args.at(-1)];
  if(output===undefined)throw new Error('unavailable');
  return output;
};
globalThis.fetch=async(url)=>({ok:true,text:async()=>String(url).endsWith('v4')?'203.0.113.0/24':'2001:db8::/32'});
syncBuiltinESMExports();
'''


class DomainDNS(unittest.TestCase):
    def run_preflight(self, *, dns=None, interfaces=None, providers=None, proxy=False):
        script = SCRIPT.read_text()
        match = re.search(r"<<'JS'\n(.*?)\nJS\n  \)", script, re.S)
        self.assertIsNotNone(match)
        dns = dns if dns is not None else {WEB: {"v4": ["198.51.100.7"]}, ADMIN: {"v4": ["198.51.100.7"]}}
        interfaces = interfaces if interfaces is not None else [{"address": "192.168.1.2", "family": "IPv4", "internal": False}]
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / ".env").write_text("ADMIN_HOST=oldadmin.test\nVNC_PUBLIC_HOST=vnc.test\n")
            (root / "preload.mjs").write_text(PRELOAD)
            (root / "fixture.json").write_text(json.dumps({"dns": dns, "interfaces": interfaces, "providers": providers or {}}))
            log = root / "calls"
            env = dict(os.environ, DNS_TEST_FIXTURE=str(root / "fixture.json"), DNS_TEST_LOG=str(log), SMTP2GO_API_KEY="do-not-forward")
            result = subprocess.run(["node", "--import", str(root / "preload.mjs"), "--input-type=module", "-", WEB, ADMIN, "old.test", "oldadmin.test", "vnc.test", "1" if proxy else "0"], input=match.group(1), cwd=root, env=env, text=True, capture_output=True)
            calls = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
            return result, calls

    def test_nat_public_ip_matches_both_domains(self):
        result, calls = self.run_preflight(providers={"https://api.ipify.org": "198.51.100.7", "https://ipv4.icanhazip.com": "198.51.100.7\n"})
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("IP publik IPv4 diperiksa untuk NAT", result.stderr)
        self.assertEqual(len(calls), 2)
        for call in calls:
            self.assertEqual(call["bin"], "curl")
            self.assertEqual(call["args"][0:6], ["-q", "-4", "--noproxy", "*", "--proto", "=https"])
            self.assertNotIn("SMTP2GO_API_KEY", call["env"])

    def test_local_address_avoids_public_queries(self):
        result, calls = self.run_preflight(interfaces=[{"address": "198.51.100.7", "family": "IPv4", "internal": False}])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(calls, [])

    def test_one_unavailable_provider_uses_the_other(self):
        result, _ = self.run_preflight(providers={"https://api.ipify.org": "198.51.100.7"})
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_mismatched_dns_or_multiple_ipv4_addresses_fail(self):
        for dns in [
            {WEB: {"v4": ["198.51.100.8"]}, ADMIN: {"v4": ["198.51.100.7"]}},
            {WEB: {"v4": ["198.51.100.7", "198.51.100.8"]}, ADMIN: {"v4": ["198.51.100.7"]}},
        ]:
            with self.subTest(dns=dns):
                result, _ = self.run_preflight(dns=dns, providers={"https://api.ipify.org": "198.51.100.7"})
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("tidak cocok dengan IP server", result.stderr)

    def test_no_public_ip_or_conflicting_observations_fail(self):
        for providers in [{}, {"https://api.ipify.org": "invalid"}, {"https://api.ipify.org": "198.51.100.7", "https://ipv4.icanhazip.com": "198.51.100.8"}]:
            with self.subTest(providers=providers):
                result, _ = self.run_preflight(providers=providers)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("IP publik", result.stderr)

    def test_unmatched_ipv6_still_fails(self):
        dns = {WEB: {"v4": ["198.51.100.7"], "v6": ["2001:db8::7"]}, ADMIN: {"v4": ["198.51.100.7"]}}
        result, _ = self.run_preflight(dns=dns, providers={"https://api.ipify.org": "198.51.100.7"})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("2001:db8::7", result.stderr)

    def test_cloudflare_mode_remains_independent_of_nat(self):
        dns = {WEB: {"v4": ["203.0.113.2"], "v6": ["2001:db8::1"]}, ADMIN: {"v4": ["203.0.113.3"]}}
        result, calls = self.run_preflight(dns=dns, proxy=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("set_real_ip_from 203.0.113.0/24", result.stdout)
        self.assertEqual(calls, [])

    def test_missing_dns_fails(self):
        result, _ = self.run_preflight(dns={})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("DNS kosong", result.stderr)

    def test_active_session_aborts_before_backup_and_restart(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            app = root / "zetavnc"
            (app / ".git").mkdir(parents=True)
            (app / "backend/src").mkdir(parents=True)
            (app / "backend/src/runtime.js").write_text("pg_advisory_xact_lock(8123)")
            (app / ".env").write_text("ADMIN_HOST=oldadmin.test\nVNC_PUBLIC_HOST=vnc.test\n")
            site = root / "site"
            site.touch()
            unit = root / "unit"
            unit.touch()
            cert = root / "cert"
            cert.touch()
            log = root / "commands"
            bindir = root / "bin"
            bindir.mkdir()
            stubs = {
                "nginx": 'echo nginx >> "$DNS_TEST_COMMANDS"',
                "systemctl": 'echo systemctl >> "$DNS_TEST_COMMANDS"',
                "pg_dump": 'echo pg_dump >> "$DNS_TEST_COMMANDS"',
                "pg_restore": 'echo pg_restore >> "$DNS_TEST_COMMANDS"',
                "runuser": 'shift 3; exec "$@"',
                "psql": 'if [[ " $* " == *" -c "* ]]; then echo 1; exit; fi\nread -r; echo t\nread -r; echo 1\nwhile read -r line; do :; done',
            }
            for name, body in stubs.items():
                path = bindir / name
                path.write_text("#!/bin/bash\n" + body + "\n")
                path.chmod(0o755)
            (root / "preload.mjs").write_text(PRELOAD)
            (root / "fixture.json").write_text(json.dumps({
                "dns": {WEB: {"v4": ["198.51.100.7"]}, ADMIN: {"v4": ["198.51.100.7"]}},
                "interfaces": [{"address": "192.168.1.2", "family": "IPv4", "internal": False}],
                "providers": {"https://api.ipify.org": "198.51.100.7"},
            }))
            script = SCRIPT.read_text().replace('[[ $EUID == 0 ]]', 'true')
            script = script.replace('cd /opt/zetavnc', f'cd {app}')
            script = script.replace('/etc/nginx/sites-available/zetavnc', str(site))
            script = script.replace('/etc/nginx/sites-enabled/zetavnc', str(site))
            script = script.replace('/etc/systemd/system/zetavnc.service', str(unit))
            script = script.replace('/var/backups/zetavnc', str(root / "backups"))
            scriptfile = root / "change-domain.sh"
            scriptfile.write_text(script)
            env = dict(os.environ, PATH=f"{bindir}:{os.environ['PATH']}", NODE_OPTIONS=f"--import={root / 'preload.mjs'}", DNS_TEST_FIXTURE=str(root / "fixture.json"), DNS_TEST_LOG=str(root / "calls"), DNS_TEST_COMMANDS=str(log))
            result = subprocess.run(["bash", str(scriptfile), "--yes", "--new-web", WEB, "--new-admin", ADMIN, "--old-web", "old.test", "--old-admin", "oldadmin.test", "--keep-vnc", "vnc.test", "--certbot-email", "admin@test.example", "--origin-cert", str(cert), "--origin-key", str(cert), "--origin-ca", str(cert)], env=env, text=True, capture_output=True, timeout=15)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("Masih ada sesi VNC/AFK aktif", result.stderr)
            self.assertFalse((root / "backups").exists())
            self.assertNotIn("systemctl", log.read_text())
            self.assertNotIn("pg_dump", log.read_text())


if __name__ == "__main__":
    unittest.main()
