"""Exercise bootstrap clone/update safety against a local synthetic Git remote."""
import importlib.util
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('installer_flow', ROOT / 'tests/installer-flow-test.py')
flow = importlib.util.module_from_spec(spec)
spec.loader.exec_module(flow)


def git(cwd, *args):
    return subprocess.run(['git', *args], cwd=cwd, check=True, text=True, capture_output=True).stdout.strip()


class BootstrapTest(unittest.TestCase):
    def test_clone_update_backup_and_local_change_protection(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / 'source'
            source.mkdir()
            git(source, 'init', '-b', 'install-test')
            git(source, 'config', 'user.name', 'Test')
            git(source, 'config', 'user.email', 'test@example.test')
            scripts = source / 'deployment/scripts'
            scripts.mkdir(parents=True)
            (scripts / 'install.sh').write_text('#!/bin/bash\ntouch "$FAKE_STATE/installed"\n')
            (scripts / 'backup.sh').write_text('#!/bin/bash\ngit -C "$(dirname "$0")/../.." rev-parse HEAD > "$FAKE_STATE/backup-head"\n')
            for file in scripts.iterdir():
                file.chmod(0o755)
            (source / 'README').write_text('first')
            git(source, 'add', '.')
            git(source, 'commit', '-m', 'first')
            original = git(source, 'rev-parse', 'HEAD')
            remote = root / 'origin.git'
            git(root, 'clone', '--bare', str(source), str(remote))
            git(source, 'remote', 'add', 'origin', str(remote))
            os_release = root / 'os-release'
            os_release.write_text('ID=ubuntu\nVERSION_ID=22.04\n')
            target = root / 'zetavnc'
            bootstrap = (ROOT / 'install.sh').read_text()
            bootstrap = bootstrap.replace('[[ $EUID -eq 0 ]]', 'true')
            bootstrap = bootstrap.replace('/etc/os-release', str(os_release))
            bootstrap = bootstrap.replace("repo='https://github.com/sannforvnc/vnc.git'", f"repo='{remote}'")
            bootstrap = bootstrap.replace("branch='coderabbit/zetavnc-j2me-rental-platform/b3a08e2c'", "branch='install-test'")
            bootstrap = bootstrap.replace("target='/opt/zetavnc'", f"target='{target}'")
            bootstrap_file = root / 'bootstrap.sh'
            bootstrap_file.write_text(bootstrap)
            bin_dir = root / 'bin'
            bin_dir.mkdir()
            (bin_dir / 'runuser').write_text('#!/bin/bash\nshift 3\nexec "$@"\n')
            (bin_dir / 'runuser').chmod(0o755)
            env = dict(os.environ, PATH=str(bin_dir)+':'+os.environ['PATH'], FAKE_STATE=str(root))
            code, output = flow.execute(bootstrap_file, root, env, {}, via_pipe=True)
            self.assertEqual(code, 0, output)
            self.assertTrue((root / 'installed').exists())
            (target / '.env').write_text('GATEWAY_API_KEY=synthetic\n')
            (source / 'README').write_text('second')
            git(source, 'add', 'README')
            git(source, 'commit', '-m', 'second')
            git(source, 'push', 'origin', 'install-test')
            code, output = flow.execute(bootstrap_file, root, env, {})
            self.assertEqual(code, 0, output)
            self.assertEqual((root / 'backup-head').read_text().strip(), original)
            self.assertEqual((target / 'README').read_text(), 'second')
            self.assertEqual((target / '.env').read_text(), 'GATEWAY_API_KEY=synthetic\n')
            (scripts / 'update.sh').write_text('#!/bin/bash\ntouch "$FAKE_STATE/updated"\n')
            git(source, 'add', '.')
            git(source, 'commit', '-m', 'add upgrade entrypoint')
            git(source, 'push', 'origin', 'install-test')
            updated = subprocess.run(['bash', '-s', '--', '--update'], input=bootstrap, env=env,
                                     text=True, capture_output=True, cwd=root, timeout=10)
            self.assertEqual(updated.returncode, 0, updated.stderr)
            self.assertTrue((root / 'updated').exists())
            self.assertEqual((target / '.env').read_text(), 'GATEWAY_API_KEY=synthetic\n')
            (target / 'README').write_text('local changes')
            code, output = flow.execute(bootstrap_file, root, env, {})
            self.assertNotEqual(code, 0)
            self.assertIn('Ada perubahan lokal', output)
            self.assertEqual((target / 'README').read_text(), 'local changes')


if __name__ == '__main__':
    unittest.main()
