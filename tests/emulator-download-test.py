"""Verify the installer falls back to the exact Git commit if archive download fails."""
import os
import shutil
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
OLD = 'eb4ac87e9a0b212ba701691eb67ee4892b2b1173'


def git(cwd, *args):
    return subprocess.run(['git', *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


class EmulatorDownloadTest(unittest.TestCase):
    def test_archive_failure_falls_back_to_pinned_git_revision(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / 'source'
            source.mkdir()
            git(source, 'init', '-b', 'main')
            git(source, 'config', 'user.name', 'Test')
            git(source, 'config', 'user.email', 'test@example.test')
            (source / 'build.xml').write_text('<project/>')
            io = source / 'src/javax/microedition/io'
            io.mkdir(parents=True)
            for name in ['Connection', 'InputConnection', 'OutputConnection', 'SocketConnection', 'HttpConnection']:
                (io / (name + '.java')).write_text('interface ' + name + ' {}')
            # Materialize only the pinned patch's original hunks in this synthetic checkout.
            for line in (ROOT / 'deployment/freej2me/input.patch').read_text().splitlines():
                if line.startswith('--- a/'):
                    target = source / 'src' / line[6:]
                    target.parent.mkdir(parents=True, exist_ok=True)
                    original = []
                elif line.startswith('@@ '):
                    offset = int(line.split('-')[1].split(',')[0]) - 1
                    original += [''] * (offset - len(original))
                elif line.startswith((' ', '-')):
                    original.append(line[1:])
                    target.write_text('\n'.join(original) + '\n')
            git(source, 'add', '.')
            git(source, 'commit', '-m', 'fixture')
            revision = git(source, 'rev-parse', 'HEAD')
            app = root / 'app/deployment/scripts'
            app.mkdir(parents=True)
            shutil.copytree(ROOT / 'deployment/freej2me', app.parent / 'freej2me')
            script = (ROOT / 'deployment/scripts/emulator.sh').read_text().replace(OLD, revision).replace('https://github.com/hex007/freej2me.git', str(source))
            (app / 'emulator.sh').write_text(script)
            fake = root / 'bin'
            fake.mkdir()
            (fake / 'curl').write_text('#!/bin/bash\nexit 22\n')
            (fake / 'ant').write_text('#!/bin/bash\ntest -f "$(dirname "$2")/src/javax/microedition/io/TcpClient.java" || exit 1\nmkdir -p "$(dirname "$2")/build"\nprintf jar > "$(dirname "$2")/build/freej2me.jar"\n')
            (fake / 'docker').write_text('#!/bin/bash\nexit 0\n')
            for f in fake.iterdir():
                f.chmod(0o755)
            env = dict(os.environ, PATH=str(fake)+':'+os.environ['PATH'])
            result = subprocess.run(['bash', str(app / 'emulator.sh')], env=env, capture_output=True, text=True, timeout=30)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn('mencoba GitHub melalui git', result.stderr)
            self.assertEqual((root / 'app/deployment/freej2me.jar').read_bytes(), b'jar')


if __name__ == '__main__':
    unittest.main()
