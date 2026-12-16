"""Exercise the one-time update against a local repository and stub services."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, check=True, text=True,
                          capture_output=True).stdout.strip()


class TaskReleaseTest(unittest.TestCase):
    def test_release_checks_and_update_order(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / "source"
            source.mkdir()
            git(source, "init", "-b", "base")
            git(source, "config", "user.name", "Test")
            git(source, "config", "user.email", "test@example.test")
            (source / "tracked").write_text("before")
            scripts = source / "deployment/scripts"
            scripts.mkdir(parents=True)
            (source / "backend/src").mkdir(parents=True)
            (source / "backend/src/runtime.js").write_text("pg_advisory_xact_lock(8123)")
            (scripts / "backup.sh").write_text("#!/bin/bash\necho backup >> \"$LOG\"\nexit ${FAIL_BACKUP:-0}\n")
            (scripts / "backup.sh").chmod(0o755)
            git(source, "add", ".")
            git(source, "commit", "-m", "base")
            base = git(source, "rev-parse", "HEAD")
            remote = root / "origin.git"
            git(root, "clone", "--bare", str(source), str(remote))
            target = root / "installed"
            git(root, "clone", str(remote), str(target))
            git(target, "config", "user.name", "Test")
            git(target, "config", "user.email", "test@example.test")
            (target / ".env").write_text("NODE_ENV=production\n")
            git(source, "checkout", "-b", "release")
            (source / "tracked").write_text("after")
            (scripts / "update.sh").write_text("echo update >> \"$LOG\"\n")
            git(source, "add", ".")
            git(source, "commit", "-m", "release")
            expected = git(source, "rev-parse", "HEAD")
            git(source, "push", str(remote), "release")
            script = (ROOT / "deployment/scripts/update-task-release.sh").read_text()
            script = script.replace("[[ $EUID -eq 0 ]]", "true")
            script = script.replace("target='/opt/zetavnc'", f"target='{target}'")
            script = script.replace("repo='https://github.com/sannforvnc/vnc.git'", f"repo='{remote}'")
            script = script.replace("branch='coderabbit/fix-package-activation/6ac1678d'", "branch='release'")
            entry = root / "update.sh"
            entry.write_text(script)
            bindir = root / "bin"
            bindir.mkdir()
            (bindir / "runuser").write_text('#!/bin/bash\nshift 3\nexec "$@"\n')
            (bindir / "runuser").chmod(0o755)
            (bindir / "psql").write_text(
                '#!/bin/bash\nread -r lock; [[ $lock == *pg_try_advisory_lock* ]] || exit 2\n'
                'echo "${LOCK_RESULT:-t}"\nread -r check; [[ $check == *emulator_instances* ]] || exit 3\n'
                'echo "${ACTIVE_SESSIONS:-0}"\nwhile read -r line; do :; done\n'
            )
            (bindir / "psql").chmod(0o755)
            log = root / "log"
            env = dict(os.environ, PATH=str(bindir) + ":" + os.environ["PATH"], LOG=str(log))
            def run(sha, **extra):
                return subprocess.run(["bash", str(entry), sha], env={**env, **extra}, capture_output=True, text=True)
            self.assertNotEqual(run("0" * 40).returncode, 0)
            self.assertEqual(git(target, "rev-parse", "HEAD"), base)
            (target / "tracked").write_text("local")
            self.assertNotEqual(run(expected).returncode, 0)
            self.assertEqual((target / "tracked").read_text(), "local")
            git(target, "checkout", "--", "tracked")
            (target / ".env").write_text("DATABASE_URL=custom\n")
            self.assertNotEqual(run(expected).returncode, 0)
            (target / ".env").write_text("NODE_ENV=production\n")
            active = run(expected, ACTIVE_SESSIONS="1")
            self.assertNotEqual(active.returncode, 0)
            self.assertIn("1 sesi VNC aktif", active.stderr)
            self.assertNotEqual(run(expected, LOCK_RESULT="f").returncode, 0)
            self.assertFalse(log.exists())
            self.assertEqual(git(target, "rev-parse", "HEAD"), base)
            self.assertNotEqual(run(expected, FAIL_BACKUP="1").returncode, 0)
            self.assertEqual(git(target, "rev-parse", "HEAD"), base)
            log.unlink()
            result = run(expected)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(log.read_text().splitlines(), ["backup", "update"])
            self.assertEqual(git(target, "rev-parse", "HEAD"), expected)
            self.assertEqual((target / ".env").read_text(), "NODE_ENV=production\n")
            (target / "tracked").write_text("local commit")
            git(target, "add", "tracked")
            git(target, "commit", "-m", "local change")
            divergent = git(target, "rev-parse", "HEAD")
            log.unlink()
            self.assertNotEqual(run(expected).returncode, 0)
            self.assertEqual(git(target, "rev-parse", "HEAD"), divergent)
            self.assertFalse(log.exists())


if __name__ == "__main__":
    unittest.main()
