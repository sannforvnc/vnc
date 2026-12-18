"""Verify static deployment order and preserve the live backend and old assets."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


def git(directory, *args):
    return subprocess.check_output(["git", "-C", str(directory), *args], text=True).strip()


class LivePortalTest(unittest.TestCase):
    def test_build_failure_leaves_live_portal_and_success_only_swaps_static_files(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            remote = root / "source"
            remote.mkdir()
            git(remote, "init", "-b", "base")
            git(remote, "config", "user.name", "Test")
            git(remote, "config", "user.email", "test@example.test")
            (remote / "backend").write_text("old backend")
            git(remote, "add", ".")
            git(remote, "commit", "-m", "base")
            base = git(remote, "rev-parse", "HEAD")
            target = root / "installed"
            git(root, "clone", str(remote), str(target))
            (target / "deployment/scripts").mkdir(parents=True)
            (target / "deployment/scripts/portal-config.mjs").write_text(
                'console.log("VITE_FIREBASE_PROJECT_ID=fixture\\nMAIL_DOMAIN=private.test")'
            )
            (target / ".env").write_text("VITE_FIREBASE_PROJECT_ID=fixture")
            live = target / "frontend/dist"
            (live / "assets").mkdir(parents=True)
            (live / "assets/old.js").write_text("open sessions use this asset")
            (live / "index.html").write_text("old portal")
            git(remote, "checkout", "-b", "release")
            (remote / "backend").write_text("new backend")
            (remote / "frontend").mkdir()
            (remote / "frontend/source").write_text("new source")
            for file in ("package.json", "package-lock.json"):
                (remote / file).write_text("{}")
            git(remote, "add", ".")
            git(remote, "commit", "-m", "release")
            revision = git(remote, "rev-parse", "HEAD")

            script = (ROOT / "deployment/scripts/publish-portal-live.sh").read_text()
            script = script.replace("[[ $EUID -eq 0 ]]", "true")
            script = script.replace("'/opt/zetavnc'", repr(str(target)))
            script = script.replace("'https://github.com/sannforvnc/vnc.git'", repr(str(remote)))
            script = script.replace("'coderabbit/fix-package-activation/6ac1678d'", "'release'")
            script = script.replace("5f7f1ed3b27a9f235648bd112a20a15206740378", base)
            script = script.replace('chown -R zetavnc:zetavnc "$work"', ":")
            bin_path = root / "bin"
            bin_path.mkdir()
            runuser = bin_path / "runuser"
            runuser.write_text("""#!/bin/bash
shift 3
case "$1" in
  env) exit 0 ;;
  ./node_modules/.bin/vite)
    [[ ${FAIL_BUILD:-0} != 1 ]] || exit 1
    [[ $VITE_FIREBASE_PROJECT_ID == fixture && $MAIL_DOMAIN != private.test ]] || exit 4
    test -f frontend/source || exit 2
    mkdir -p frontend/dist/assets frontend/dist/tutorial
    printf %s 'new portal' > frontend/dist/index.html
    printf %s 'new chunk' > frontend/dist/assets/new.js
    cp "$MEDIA"/* frontend/dist/tutorial/
    ;;
  *) exit 3 ;;
esac
""")
            runuser.chmod(0o755)
            env = dict(os.environ, PATH=f"{bin_path}:{os.environ['PATH']}",
                       MEDIA=str(ROOT / "frontend/public/tutorial"))

            def publish(sha, fail="0"):
                return subprocess.run(["bash", "-s", "--", sha], input=script,
                                      env=dict(env, FAIL_BUILD=fail),
                                      text=True, capture_output=True, timeout=10)

            self.assertNotEqual(publish("0" * 40).returncode, 0)
            self.assertNotEqual(publish(revision, "1").returncode, 0)
            self.assertEqual((live / "index.html").read_text(), "old portal")
            self.assertFalse((live / "assets/new.js").exists())
            result = publish(revision)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual((live / "index.html").read_text(), "new portal")
            self.assertEqual((live / "assets/new.js").read_text(), "new chunk")
            self.assertEqual((live / "assets/old.js").read_text(), "open sessions use this asset")
            self.assertTrue((live / "tutorial/panduan-vps-v1.mp4").is_file())
            self.assertTrue((live / "tutorial/panduan-akun-cloud-v1.mp4").is_file())
            self.assertEqual((target / "backend").read_text(), "old backend")
            self.assertEqual(git(target, "rev-parse", "HEAD"), base)


if __name__ == "__main__":
    unittest.main()
