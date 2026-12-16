"""Exercise the live publisher against a local checkout and static directory."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


def git(directory, *args):
    return subprocess.check_output(["git", "-C", str(directory), *args], text=True).strip()


class LiveTutorialTest(unittest.TestCase):
    def test_preserves_checkout_and_existing_portal_assets(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            remote = root / "origin"
            remote.mkdir()
            git(remote, "init", "-b", "base")
            git(remote, "config", "user.name", "Test")
            git(remote, "config", "user.email", "test@example.test")
            (remote / "existing").write_text("live backend")
            git(remote, "add", ".")
            git(remote, "commit", "-m", "baseline")
            target = root / "installed"
            git(root, "clone", str(remote), str(target))
            base = git(target, "rev-parse", "HEAD")
            static = target / "frontend/dist"
            static.mkdir(parents=True)
            (static / "index.html").write_text("live portal")
            git(remote, "checkout", "-b", "release")
            tutorial = remote / "frontend/public/tutorial"
            tutorial.mkdir(parents=True)
            for name in ("index.html", "tutorial-v1.css", "panduan-zetavnc-v1.mp4", "panduan-zetavnc-v1.vtt"):
                file = ROOT / "frontend/public/tutorial" / name
                (tutorial / name).write_bytes(file.read_bytes())
            (remote / "existing").write_text("different backend")
            git(remote, "add", ".")
            git(remote, "commit", "-m", "tutorial release")
            commit = git(remote, "rev-parse", "HEAD")

            script = (ROOT / "deployment/scripts/publish-tutorial-live.sh").read_text()
            script = script.replace("[[ $EUID -eq 0 ]]", "true")
            script = script.replace("'/opt/zetavnc'", repr(str(target)))
            script = script.replace("'https://github.com/sannforvnc/vnc.git'", repr(str(remote)))
            script = script.replace("'coderabbit/fix-package-activation/6ac1678d'", "'release'")
            bin_path = root / "bin"
            bin_path.mkdir()
            for name in ("systemctl", "docker", "npm", "psql"):
                command = bin_path / name
                command.write_text("#!/bin/bash\ntouch " + str(root / "forbidden") + "\nexit 1\n")
                command.chmod(0o755)
            env = dict(os.environ, PATH=f"{bin_path}:{os.environ['PATH']}")

            def publish(sha):
                return subprocess.run(["bash", "-s", "--", sha], input=script, env=env,
                                      text=True, capture_output=True, timeout=10)

            self.assertNotEqual(publish("0" * 40).returncode, 0)
            self.assertFalse((static / "tutorial").exists())
            for _ in range(2):
                result = publish(commit)
                self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(git(target, "rev-parse", "HEAD"), base)
            self.assertEqual((target / "existing").read_text(), "live backend")
            self.assertEqual((static / "index.html").read_text(), "live portal")
            for file in tutorial.iterdir():
                self.assertEqual((static / "tutorial" / file.name).read_bytes(), file.read_bytes())
            self.assertFalse((root / "forbidden").exists())


if __name__ == "__main__":
    unittest.main()
