"""Exercise managed WireGuard provisioning and reruns without touching host networking."""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class VpnInstallTest(unittest.TestCase):
    def test_profiles_split_tunnel_and_existing_configuration(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            scripts = root / "deployment/scripts"
            scripts.mkdir(parents=True)
            config = root / "vpn"
            script = (ROOT / "deployment/scripts/vpn.sh").read_text()
            for old, new in [
                ("[[ $EUID -eq 0 ]]", "true"),
                ("/etc/wireguard", str(config)),
                ("/etc/systemd/system/zetavnc.service.d", str(root / "unit")),
                ("/run/lock/zetavnc-wireguard.lock", str(root / "lock")),
            ]:
                script = script.replace(old, new)
            (scripts / "vpn.sh").write_text(script)
            (root / ".env").write_text("GATEWAY_API_KEY=synthetic\n")
            bin_dir = root / "bin"
            bin_dir.mkdir()
            fake = {
                "ip": '[[ $* == "-4 -o addr show dev wg-zeta" ]] && echo "1: wg-zeta inet 10.77.240.1/24"; [[ $1 != link ]]',
                "wg": 'case "$*" in genkey) echo fake-private;; pubkey) cat >/dev/null; echo fake-client;; "show wg-zeta public-key") echo fake-server;; "show wg-zeta listen-port") echo 51821;; set*) ;; *) exit 1;; esac',
                "ufw": 'echo "$*" >> "$STATE/firewall"; [[ $1 != status ]] || echo "Status: active"',
                "ss": "true",
                "systemctl": 'echo "$*" >> "$STATE/systemd"',
                "runuser": 'case "$*" in *"coalesce(host"*) if [[ -f "$STATE/ip" ]]; then cat "$STATE/ip"; else echo none; fi;; *"returning id"*) echo 10.77.240.2 > "$STATE/ip"; echo 42;; esac',
            }
            for name, body in fake.items():
                tool = bin_dir / name
                tool.write_text("#!/bin/bash\n" + body + "\n")
                tool.chmod(0o700)
            env = dict(os.environ, PATH=f"{bin_dir}:{os.environ['PATH']}",
                       STATE=tmp, ZETA_VPN_ENDPOINT="vpn.example.test", ZETA_VPN_USER_ID="42")
            command = ["bash", str(scripts / "vpn.sh")]
            for _ in range(2):
                result = subprocess.run(command, env=env, capture_output=True, text=True)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertNotIn("fake-private", result.stdout)
            server = config / "wg-zeta.conf"
            self.assertEqual(server.read_text().count("[Peer]"), 1)
            profile = config / "zetavnc-clients/pelanggan-42.conf"
            self.assertEqual(profile.stat().st_mode & 0o777, 0o600)
            self.assertIn("AllowedIPs = 10.77.240.1/32", profile.read_text())
            self.assertIn("Endpoint = vpn.example.test:51821", profile.read_text())
            self.assertEqual((root / ".env").read_text().count("VNC_VPN_INTERFACE"), 1)
            self.assertIn("route prepend deny in on wg-zeta", (root / "firewall").read_text())
            self.assertIn("deny in to 10.77.240.1 port 5900:5999", (root / "firewall").read_text())
            self.assertIn("allow in on wg-zeta from 10.77.240.0/24", (root / "firewall").read_text())
            before = (root / "firewall").read_text()
            request = subprocess.run(command + ["--profile-request"], input="42\n",
                                     env=env, text=True, capture_output=True)
            self.assertEqual(request.returncode, 0, request.stderr)
            self.assertEqual(request.stdout, profile.read_text())
            denied = subprocess.run(command + ["--profile-request"], input="42; id\n",
                                    env=env, text=True, capture_output=True)
            self.assertNotEqual(denied.returncode, 0)
            self.assertNotIn("fake-private", denied.stdout)
            (root / "ip").write_text("none")
            revoked = subprocess.run(command + ["--profile-request"], input="42\n",
                                     env=env, text=True, capture_output=True)
            self.assertNotEqual(revoked.returncode, 0)
            self.assertNotIn("fake-private", revoked.stdout)
            self.assertEqual((root / "firewall").read_text(), before)
            (root / ".env").write_text("VNC_VPN_INTERFACE=wg0\n")
            result = subprocess.run(command, env=env, capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual((root / ".env").read_text(), "VNC_VPN_INTERFACE=wg0\n")


if __name__ == "__main__":
    unittest.main()
