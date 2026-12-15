"""Check upgrade ordering and fail-closed behavior without modifying a host."""
from pathlib import Path
import os
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent


class UpdateTest(unittest.TestCase):
    def test_upgrade_orders_backup_before_migrations_and_does_not_restart_on_failure(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            scripts = root / "deployment/scripts"
            scripts.mkdir(parents=True)
            (scripts / "setup-egress.sh").write_text("exit 0\n")
            (scripts / "emulator.sh").write_text('echo emulator >> "$LOG"\nexit "${FAIL_IMAGE:-0}"\n')
            envfile = root / ".env"
            initial_env = "NODE_ENV=production\n"
            envfile.write_text(initial_env)
            script = (ROOT / "deployment/scripts/update.sh").read_text().replace("[[ $EUID -eq 0 ]]", "true")
            (scripts / "update.sh").write_text(script)
            (scripts / "health-check.sh").write_text('#!/bin/bash\necho health >> "$LOG"\n')
            (scripts / "health-check.sh").chmod(0o700)
            (scripts / "publish-worker-release.sh").write_text('echo release >> "$LOG"\n')
            stubs = root / "bin"
            stubs.mkdir()
            for name in ["runuser", "npm", "systemctl"]:
                path = stubs / name
                path.write_text('#!/bin/bash\nprintf "%s %s\\n" "${0##*/}" "$*" >> "$LOG"\nif [[ $FAIL_MIGRATION == 1 && "$*" == *"npm run db"* ]]; then exit 1; fi\n')
                path.chmod(0o700)
            log = root / "steps"
            env = dict(os.environ, PATH=f"{stubs}:{os.environ['PATH']}", LOG=str(log), FAIL_MIGRATION="0")
            command = ["bash", str(scripts / "update.sh")]
            subprocess.run(command, env=env, check=True, capture_output=True)
            steps = log.read_text()
            self.assertLess(steps.index("backup.sh"), steps.index("npm run db"))
            self.assertLess(steps.index("npm run db"), steps.index("npm run seed:starter"))
            self.assertLess(steps.index("npm run seed:starter"), steps.index("restart zetavnc"))
            self.assertLess(steps.index("health"), steps.index("release"))
            self.assertLess(steps.index("emulator"), steps.index("restart zetavnc"))
            log.write_text("")
            failed = subprocess.run(command, env=dict(env, FAIL_IMAGE="1"), capture_output=True)
            self.assertNotEqual(failed.returncode, 0)
            self.assertNotIn("restart zetavnc", log.read_text())
            self.assertNotIn("release", log.read_text())
            self.assertEqual(envfile.read_text(), initial_env)
            log.write_text("")
            bad = subprocess.run(command, env=dict(env, FAIL_MIGRATION="1"), capture_output=True)
            self.assertNotEqual(bad.returncode, 0)
            self.assertNotIn("npm run seed:starter", log.read_text())
            self.assertNotIn("restart zetavnc", log.read_text())
            self.assertNotIn("release", log.read_text())
            (scripts / "vpn.sh").write_text('#!/bin/bash\necho vpn >> "$LOG"\nexit "${FAIL_VPN:-0}"\n')
            log.write_text("")
            subprocess.run(command + ["--update-vpn"], env=env, check=True, capture_output=True)
            steps = log.read_text()
            self.assertLess(steps.index("npm run db"), steps.index("vpn"))
            self.assertLess(steps.index("vpn"), steps.index("restart zetavnc"))
            log.write_text("")
            bad = subprocess.run(command + ["--update-vpn"], env=dict(env, FAIL_VPN="1"), capture_output=True)
            self.assertNotEqual(bad.returncode, 0)
            self.assertIn("restart zetavnc", log.read_text())
            log.write_text("")
            envfile.write_text("DATABASE_URL=postgresql://example.test/override\n")
            bad = subprocess.run(command, env=env, capture_output=True)
            self.assertNotEqual(bad.returncode, 0)
            self.assertEqual(log.read_text(), "")


if __name__ == "__main__":
    unittest.main()
