#!/usr/bin/env python3
"""Exercise the installer's checks without running package or system commands."""
import os
from pathlib import Path
import shlex
import subprocess
import tempfile
import unittest


class PreflightTest(unittest.TestCase):
    def test_existing_paths_and_machine_checks(self):
        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            root, config, legacy = (base / name for name in ("root", "conf", "legacy"))
            bindir = base / "bin"
            bindir.mkdir()
            marker = base / "apt-called"
            (bindir / "apt-get").write_text(f"#!/bin/sh\ntouch {shlex.quote(str(marker))}\nexit 73\n")
            (bindir / "apt-get").chmod(0o755)
            uname = bindir / "uname"
            uname.write_text("#!/bin/sh\necho x86_64\n")
            uname.chmod(0o755)

            script = Path("scripts/install.sh").read_text()
            script = script.replace("root=/opt/zeta-rust", f"root={shlex.quote(str(root))}")
            script = script.replace("conf=/etc/zeta-rust", f"conf={shlex.quote(str(config))}")
            script = script.replace("/opt/zetavnc", str(legacy))
            script = script.replace("$EUID != 0", f"$EUID != {os.geteuid()}")
            candidate = base / "install.sh"
            candidate.write_text(script)
            env = dict(PATH=f"{bindir}:{os.environ['PATH']}",
                       WEB_HOST="web.example.test", ADMIN_HOST="admin.example.test",
                       ADMIN_EMAIL="admin@example.test")

            def invoke():
                marker.unlink(missing_ok=True)
                return subprocess.run(["bash", str(candidate)], env=env,
                                      text=True, capture_output=True)

            for path in (root, config, legacy):
                with self.subTest(path=path):
                    path.mkdir()
                    result = invoke()
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn(str(path), result.stderr)
                    self.assertFalse(marker.exists())
                    path.rmdir()

            legacy.symlink_to(base / "missing")
            result = invoke()
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(str(legacy), result.stderr)
            self.assertFalse(marker.exists())
            legacy.unlink()

            uname.write_text("#!/bin/sh\necho aarch64\n")
            result = invoke()
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("x86_64", result.stderr)
            self.assertFalse(marker.exists())
            uname.write_text("#!/bin/sh\necho x86_64\n")

            result = invoke()
            self.assertEqual(result.returncode, 73)
            self.assertTrue(marker.exists())


if __name__ == "__main__":
    unittest.main()
