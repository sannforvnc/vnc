"""Use real Git history and a fake controller/Docker to exercise worker updates."""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BRANCH = "coderabbit/zetavnc-j2me-rental-platform/b3a08e2c"
TASK_BRANCH = "coderabbit/fix-package-activation/6ac1678d"


class WorkerUpdate(unittest.TestCase):
    def test_worker_defers_active_sessions_and_uses_only_deployed_commit(self):
        with tempfile.TemporaryDirectory() as folder:
            tmp = Path(folder)
            main, worker = tmp / "main", tmp / "worker"

            def git(path, *args):
                return subprocess.check_output(["git", "-C", path, *args], text=True,
                                               stderr=subprocess.DEVNULL).strip()

            main.mkdir()
            git(main, "init", "-b", BRANCH)
            git(main, "config", "user.email", "test@example.test")
            git(main, "config", "user.name", "Test")
            source = main / "backend/src/region-worker.js"
            source.parent.mkdir(parents=True)
            (main / "deployment/scripts").mkdir(parents=True)
            (main / "deployment/scripts/setup-egress.sh").write_text("exit 0\n")
            (main / "deployment/scripts/emulator.sh").write_text('echo rebuild >> "$TRACE"\n')
            overlay = main / "deployment/freej2me/Connector.java"
            overlay.parent.mkdir()
            overlay.write_text("// original")
            source.write_text("// initial\n")
            git(main, "add", ".")
            git(main, "commit", "-m", "initial")
            initial = git(main, "rev-parse", "HEAD")
            subprocess.check_call(["git", "clone", "-q", main, worker])
            git(main, "checkout", "-b", TASK_BRANCH)
            overlay.write_text("// patched")
            git(main, "commit", "-am", "released")
            released = git(main, "rev-parse", "HEAD")
            source.write_text("// fetched, not deployed\n")
            git(main, "commit", "-am", "future")
            (tmp / "marker").write_text("ZETA_CONTROL_URL=https://admin.example.test\nZETA_REGION_ID=synthetic\nZETA_WORKER_KEY=fixture\n")

            script = (ROOT / "deployment/scripts/worker-update.sh").read_text()
            for old, new in [
                ("/opt/zetavnc-worker", str(worker)),
                ("/etc/zetavnc-worker.env", str(tmp / "marker")),
                ("/run/lock/zetavnc-worker-install.lock", str(tmp / "lock")),
                ("/opt/.zetavnc-stage.", str(tmp / ".stage.")),
                ("https://github.com/sannforvnc/vnc.git", str(main)),
                ("/usr/local/libexec/zeta-egress", str(tmp / "bin/zeta-egress")),
            ]:
                script = script.replace(old, new)

            bindir = tmp / "bin"
            bindir.mkdir()
            for name, body in {
                "curl": 'printf "%s" "$WANTED"',
                "docker": 'printf "%s" "$RUNNING"',
                "npm": 'mkdir -p node_modules && touch node_modules/ready',
                "systemctl": 'echo "$*" >> "$TRACE"',
                "zeta-egress": '[[ $1 == --check ]]',
            }.items():
                stub = bindir / name
                stub.write_text("#!/bin/bash\n" + body + "\n")
                stub.chmod(0o700)
            env = dict(os.environ, PATH=f"{bindir}:{os.environ['PATH']}",
                       WANTED=released, TRACE=str(tmp / "trace"))
            busy = subprocess.run(["bash", "-c", script], env=dict(env, RUNNING="123"),
                                  capture_output=True, text=True)
            self.assertEqual(busy.returncode, 0, busy.stderr)
            self.assertEqual(git(worker, "rev-parse", "HEAD"), initial)
            self.assertFalse((tmp / "trace").exists())
            bad = subprocess.run(["bash", "-c", script], env=dict(env, WANTED="a" * 40),
                                 capture_output=True, text=True)
            self.assertNotEqual(bad.returncode, 0)
            self.assertEqual(git(worker, "rev-parse", "HEAD"), initial)
            self.assertFalse((tmp / "trace").exists())
            ok = subprocess.run(["bash", "-c", script], env=env, capture_output=True, text=True)
            self.assertEqual(ok.returncode, 0, ok.stderr)
            self.assertEqual(git(worker, "rev-parse", "HEAD"), released)
            self.assertTrue((worker / "node_modules/ready").exists())
            self.assertEqual((tmp / "trace").read_text().splitlines(),
                             ["stop zetavnc-worker", "rebuild", "start zetavnc-worker"])
            args = ["bash", "-c", script, "worker-update.sh", "--release", released,
                    "--controller", "https://new-admin.example.test", "--enable-game-network"]
            old_config = (tmp / "marker").read_text()
            busy_config = subprocess.run(args, env=dict(env, RUNNING="123"), capture_output=True, text=True)
            self.assertEqual(busy_config.returncode, 0, busy_config.stderr)
            self.assertEqual((tmp / "marker").read_text(), old_config)
            configured = subprocess.run(args, env=env, capture_output=True, text=True)
            self.assertEqual(configured.returncode, 0, configured.stderr)
            self.assertNotIn("fixture", configured.stdout + configured.stderr)
            self.assertEqual(set((tmp / "marker").read_text().splitlines()), {
                "ZETA_CONTROL_URL=https://new-admin.example.test", "ZETA_REGION_ID=synthetic",
                "ZETA_WORKER_KEY=fixture", "GAME_NETWORK=restricted",
            })
            self.assertEqual((tmp / "marker").stat().st_mode & 0o777, 0o600)


if __name__ == "__main__":
    unittest.main()
