"""Exercise bootstrap decisions with isolated paths and mocked system commands."""
import os
from pathlib import Path
import runpy
import shutil
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
execute = runpy.run_path(str(ROOT / "tests/installer-flow-test.py"))["execute"]


class FreshServerTest(unittest.TestCase):
    def test_guards_and_handoff(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            target = root / "app"
            commands = root / "bin"
            commands.mkdir()
            os_release = root / "os-release"
            os_release.write_text("ID=ubuntu\nVERSION_ID=22.04\n")
            script = (ROOT / "deployment/scripts/install-fresh-server.sh").read_text()
            script = script.replace("/etc/os-release", str(os_release))
            script = script.replace("$EUID == 0 && ", "")
            script = script.replace("/opt/zetavnc", str(target))
            script = script.replace("/etc/systemd/system", str(root / "systemd"))
            script = script.replace("/etc/nginx/sites-available", str(root / "nginx"))
            script = script.replace("command -v psql >/dev/null", '[[ -e "$FAKE_STATE/psql" ]]')
            script = script.replace("attempt<30", "attempt<1")
            boot = root / "bootstrap"
            boot.write_text(script)
            fixtures = {
                "getent": "#!/bin/bash\nexit 2\n",
                "ss": """#!/bin/bash
[[ -e "$FAKE_STATE/sshbad" ]] && exit 0
if [[ -e "$FAKE_STATE/socket" ]]; then
  echo 'LISTEN 0 4096 *:2222 *:* users:(("systemd",pid=1,fd=4))'
elif [[ ${*: -1} == 'sport = :2222' ]]; then
  echo 'LISTEN 0 128 *:2222 *:* users:(("sshd",pid=7,fd=4))'
fi
exit 0
""",
                "systemctl": """#!/bin/bash
[[ -e "$FAKE_STATE/socket" ]] || exit 1
case "$1" in
  is-active) exit 0 ;;
  show) echo '[::]:2222 (Stream)' ;;
  *) exit 1 ;;
esac
""",
                "python3": '#!/bin/bash\ncat >/dev/null\n[[ ! -e "$FAKE_STATE/dnsbad" ]]\n',
                "timedatectl": '#!/bin/bash\n[[ -e "$FAKE_STATE/timebad" ]] && echo no || echo yes\n',
                "sleep": "#!/bin/bash\nexit 0\n",
                "git": """#!/bin/bash
if [[ $1 == clone ]]; then
  mkdir -p "$FAKE_TARGET/deployment/scripts"
  cat >"$FAKE_TARGET/deployment/scripts/install.sh" <<'SH'
#!/bin/bash
echo "HANDOFF $SSH_PORT $*"
SH
fi
exit 0
""",
            }
            for name, content in fixtures.items():
                file = commands / name
                file.write_text(content)
                file.chmod(0o755)
            env = dict(os.environ, PATH=str(commands) + ":" + os.environ["PATH"],
                       FAKE_STATE=str(root), FAKE_TARGET=str(target))
            rev, ip = "a" * 40, "49.128.191.56"

            def run(port="2222", connection=""):
                return execute(boot, root, dict(env, SSH_CONNECTION=connection),
                               {"Port SSH yang": port}, rev, ip)

            (root / "psql").touch()
            code, output = run()
            self.assertNotEqual(code, 0)
            self.assertIn("PostgreSQL sudah ada", output)
            self.assertFalse(target.exists())
            (root / "psql").unlink()

            code, output = run("2223")
            self.assertNotEqual(code, 0)
            self.assertIn("Port SSH tidak terdeteksi", output)
            self.assertFalse(target.exists())

            (root / "sshbad").touch()
            code, output = run()
            self.assertNotEqual(code, 0)
            self.assertIn("Port SSH tidak terdeteksi", output)
            self.assertFalse(target.exists())

            code, output = run(connection="192.0.2.8 54321 192.0.2.10 65536")
            self.assertNotEqual(code, 0)
            self.assertIn("Port SSH tidak valid", output)
            self.assertFalse(target.exists())

            code, output = run(connection="192.0.2.8 54321 192.0.2.10 22")
            self.assertEqual(code, 0, output)
            self.assertIn("HANDOFF 22 --update-vnc-public", output)
            shutil.rmtree(target)
            (root / "sshbad").unlink()

            (root / "dnsbad").touch()
            code, _ = run()
            self.assertNotEqual(code, 0)
            self.assertFalse(target.exists())
            (root / "dnsbad").unlink()

            (root / "timebad").touch()
            code, output = run()
            self.assertNotEqual(code, 0)
            self.assertIn("belum sinkron", output)
            self.assertFalse(target.exists())
            (root / "timebad").unlink()

            code, output = run()
            self.assertEqual(code, 0, output)
            self.assertIn("HANDOFF 2222 --update-vnc-public", output)
            shutil.rmtree(target)

            (root / "socket").touch()
            code, output = run("222")
            self.assertNotEqual(code, 0)
            self.assertIn("Port SSH tidak terdeteksi", output)
            self.assertFalse(target.exists())
            code, output = run()
            self.assertEqual(code, 0, output)
            self.assertIn("HANDOFF 2222 --update-vnc-public", output)
            code, output = run()
            self.assertNotEqual(code, 0)
            self.assertIn("Instalasi sudah ada", output)


if __name__ == "__main__":
    unittest.main()
