import errno
import os
from pathlib import Path
import pty
import select
import subprocess
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parent.parent
HELPER = ROOT / 'deployment/scripts/gateway-env.sh'
SECRET = 'synthetic-$+/=key\\with"quotes'


def run_interactive(envfile, inputs):
    pid, fd = pty.fork()
    if pid == 0:
        os.execvp('bash', ['bash', '-c', 'set -euo pipefail; source "$1"; exec 3</dev/tty; zeta_prompt_gateway "$2"; zeta_save_gateway "$2"', 'test', str(HELPER), str(envfile)])
    out = b''
    sent = 0
    end = time.monotonic() + 10
    status = None
    while time.monotonic() < end:
        readable, _, _ = select.select([fd], [], [], .1)
        if readable:
            try:
                data = os.read(fd, 4096)
            except OSError as e:
                if e.errno == errno.EIO:
                    break
                raise
            if not data:
                break
            out += data
        while sent < len(inputs) and out.count(b'input tidak ditampilkan') > sent:
            os.write(fd, (inputs[sent] + '\n').encode())
            sent += 1
    else:
        os.kill(pid, 9)
        raise AssertionError('Installer input timed out')
    _, status = os.waitpid(pid, 0)
    os.close(fd)
    return os.waitstatus_to_exitcode(status), out.decode(errors='replace')


class InstallerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.envfile = Path(self.tmp.name) / '.env'
        self.original = "NODE_ENV=production\nADMIN_HOST=example.test\nGATEWAY_API_KEY=\n"
        self.envfile.write_text(self.original)
        self.envfile.chmod(0o640)

    def tearDown(self):
        self.tmp.cleanup()

    def test_hidden_key_preserves_config_and_restart(self):
        code, output = run_interactive(self.envfile, [SECRET])
        self.assertEqual(code, 0, output)
        self.assertNotIn(SECRET, output)
        self.assertEqual(self.envfile.stat().st_mode & 0o777, 0o640)
        self.assertTrue(self.envfile.read_text().startswith(self.original))
        env = dict(os.environ, EXPECTED=SECRET)
        env.pop('GATEWAY_API_KEY', None)
        subprocess.run(['node', '--env-file='+str(self.envfile), '-e', 'if(process.env.GATEWAY_API_KEY!==process.env.EXPECTED)process.exit(1)'], env=env, check=True)
        before = self.envfile.read_bytes()
        code, output = run_interactive(self.envfile, [])
        self.assertEqual(code, 0, output)
        self.assertIn('dipertahankan', output)
        self.assertEqual(self.envfile.read_bytes(), before)

    def test_rejects_empty_and_incompatible_quotes_then_accepts_key(self):
        code, output = run_interactive(self.envfile, ['', "can't\"", 'sample-key'])
        self.assertEqual(code, 0, output)
        self.assertEqual(output.count('tidak boleh kosong'), 2)
        self.assertNotIn('sample-key', output)
        self.assertIn("GATEWAY_API_KEY='sample-key'", self.envfile.read_text())

    def test_key_containing_single_quote_is_supported(self):
        key = "sample'key"
        code, output = run_interactive(self.envfile, [key])
        self.assertEqual(code, 0, output)
        self.assertNotIn(key, output)
        env = dict(os.environ, EXPECTED=key)
        env.pop('GATEWAY_API_KEY', None)
        subprocess.run(['node', '--env-file='+str(self.envfile), '-e', 'if(process.env.GATEWAY_API_KEY!==process.env.EXPECTED)process.exit(1)'], env=env, check=True)

    def test_existing_key_is_never_replaced(self):
        self.envfile.write_text("GATEWAY_API_KEY='original'\n")
        code, output = run_interactive(self.envfile, [])
        self.assertEqual(code, 0, output)
        self.assertEqual(self.envfile.read_text(), "GATEWAY_API_KEY='original'\n")

    def test_symlink_without_key_is_not_changed(self):
        target = Path(self.tmp.name) / 'target'
        target.write_text('GATEWAY_API_KEY=\n')
        self.envfile.unlink()
        self.envfile.symlink_to(target)
        code, output = run_interactive(self.envfile, [])
        self.assertNotEqual(code, 0)
        self.assertIn('symbolic link', output)
        self.assertEqual(target.read_text(), 'GATEWAY_API_KEY=\n')


if __name__ == '__main__':
    unittest.main()
