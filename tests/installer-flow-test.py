"""Exercise the real installer with mocked system services in a temporary tree."""
import errno
import os
from pathlib import Path
import pty
import select
import shutil
import subprocess
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parent.parent
PASSWORD = 'synthetic-password-123'


def execute(script, cwd, env, responses, *args):
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(cwd)
        command = ['bash', str(script), *args]
        os.execvpe('bash', command, env)
    output = b''
    pending = dict(responses)
    end = time.monotonic() + 15
    while time.monotonic() < end:
        ready, _, _ = select.select([fd], [], [], .1)
        if ready:
            try:
                chunk = os.read(fd, 4096)
            except OSError as exc:
                if exc.errno == errno.EIO:
                    break
                raise
            if not chunk:
                break
            output += chunk
        for prompt, value in list(pending.items()):
            if prompt.encode() in output:
                os.write(fd, (value + '\n').encode())
                del pending[prompt]
    else:
        os.kill(pid, 9)
        raise AssertionError('Installer timed out')
    _, status = os.waitpid(pid, 0)
    os.close(fd)
    return os.waitstatus_to_exitcode(status), output.decode(errors='replace')


class InstallerFlowTest(unittest.TestCase):
    def test_restore(self):
        self.run_install(True)

    def test_fresh_setup_and_safe_rerun(self):
        self.run_install(False)

    def run_install(self, restoring):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            app = root / 'zetavnc'
            (app / 'deployment/scripts').mkdir(parents=True)
            shutil.copy(ROOT / 'deployment/scripts/portal-common.sh', app / 'deployment/scripts/portal-common.sh')
            shutil.copy(ROOT / 'deployment/scripts/portal-config.mjs', app / 'deployment/scripts/portal-config.mjs')
            shutil.copytree(ROOT / 'deployment/defaults', app / 'deployment/defaults')
            shutil.copy(ROOT / '.env.example', app / '.env.example')
            shutil.copy(ROOT / 'deployment/scripts/gateway-env.sh', app / 'deployment/scripts/gateway-env.sh')
            shutil.copy(ROOT / "deployment/scripts/cloud-key.sh", app / "deployment/scripts/cloud-key.sh")
            shutil.copytree(ROOT / 'deployment/systemd', app / 'deployment/systemd')
            shutil.copytree(ROOT / 'deployment/nginx', app / 'deployment/nginx')
            # Redirect OS checks and service files to the isolated tree. All external
            # system commands below are stubs; this is not a real Ubuntu install.
            os_release = root / 'os-release'
            os_release.write_text('ID=ubuntu\nVERSION_ID=22.04\n')
            (root / 'etc/systemd/system').mkdir(parents=True)
            (root / 'etc/nginx/sites-available').mkdir(parents=True)
            (root / 'etc/nginx/sites-enabled').mkdir(parents=True)
            script = (ROOT / 'deployment/scripts/install.sh').read_text()
            script = script.replace('/var/backups/zetavnc',str(root/'backup'))
            script = script.replace('/etc/os-release', str(os_release))
            script = script.replace('[[ $EUID == 0 && $ID == ubuntu && $VERSION_ID == 22.04 ]]', '[[ $ID == ubuntu && $VERSION_ID == 22.04 ]]')
            script = script.replace('/opt/zetavnc', str(app))
            script = script.replace('/etc/systemd/system', str(root / 'etc/systemd/system'))
            script = script.replace('/etc/nginx/sites-', str(root / 'etc/nginx/sites-'))
            recovery = root / 'recovery'
            recovery.mkdir(mode=0o700)
            restore = (ROOT / 'deployment/scripts/restore-node.sh').read_text()
            restore = restore.replace('/root/zetavnc-recovery', str(recovery))
            restore = restore.replace('== 0:700', f'== {os.getuid()}:700')
            restore = restore.replace('/etc/systemd/system', str(root / 'etc/systemd/system'))
            restore = restore.replace('/etc/nginx/sites-', str(root / 'etc/nginx/sites-'))
            (app / 'deployment/scripts/restore-node.sh').write_text(restore)
            shutil.copy(ROOT / 'deployment/scripts/check-restore.mjs', app / 'deployment/scripts')
            installer = app / 'deployment/scripts/install.sh'
            installer.write_text(script)
            for name in ['emulator.sh', 'setup-egress.sh', 'health-check.sh', 'publish-worker-release.sh']:
                (app / 'deployment/scripts' / name).write_text('#!/bin/bash\nexit 0\n')
                (app / 'deployment/scripts' / name).chmod(0o755)
            bin_dir = root / 'bin'
            bin_dir.mkdir()
            for command in ['apt-get', 'systemctl', 'ufw', 'nginx', 'certbot', 'curl', 'docker', 'npm', 'node', 'psql', 'groupadd']:
                (bin_dir / command).write_text('#!/bin/bash\nexit 0\n')
            (bin_dir / 'ss').write_text('#!/bin/bash\necho sshd\n')
            (bin_dir / 'timedatectl').write_text('#!/bin/bash\necho yes\n')
            (bin_dir / 'pg_restore').write_text('#!/bin/bash\nexit 0\n')
            (bin_dir / 'chown').write_text('#!/bin/bash\nexit 0\n')
            (bin_dir / 'node').write_text('#!/bin/bash\n[[ $2 == check ]] && exit 0\nexec '+shutil.which('node')+' "$@"\n')
            (bin_dir / 'getent').write_text('#!/bin/bash\nexit 0\n')
            (bin_dir / 'id').write_text('#!/bin/bash\n[[ -e "$FAKE_STATE/user" ]]\n')
            (bin_dir / 'useradd').write_text('#!/bin/bash\ntouch "$FAKE_STATE/user"\n')
            (bin_dir / 'runuser').write_text('''#!/bin/bash
case "$*" in
  *"mail-key.mjs status"*) [[ -e "$FAKE_STATE/mail" ]] && echo yes || echo no; exit 0;;
  *"mail-key.mjs"*) cat >/dev/null; touch "$FAKE_STATE/mail";exit 0;;
  *"select 1 from admins limit 1"*) [[ -e "$FAKE_STATE/admin" ]] && echo 1; exit 0;;
  *"backend/src/setup.js"*) touch "$FAKE_STATE/admin"; exit 0;;
  *"pg_database"*) [[ -e "$FAKE_STATE/empty" ]] || echo 1; exit 0;;
  *"pg_restore"*) cat >/dev/null; touch "$FAKE_STATE/admin"; exit 0;;
  *"pg_roles"*) echo 1; exit 0;;
esac
exit 0
''')
            (bin_dir / 'install').write_text('''#!/bin/bash
args=()
while (($#)); do
  if [[ $1 == -o || $1 == -g ]]; then shift 2; else args+=("$1"); shift; fi
done
exec /usr/bin/install "${args[@]}"
''')
            for file in bin_dir.iterdir():
                file.chmod(0o755)
            env = dict(os.environ, PATH=str(bin_dir)+':'+os.environ['PATH'], FAKE_STATE=str(root))
            if restoring:
                env['SSH_PORT'] = '2222'
                (recovery / 'storage').mkdir()
                (recovery / 'storage/save').write_text('fixture')
                (recovery / 'db.dump').write_text('stub')
                config = recovery / '.env'
                shutil.copy(app / '.env.example', config)
                code, output = execute(installer, app, env, {}, '--restore')
                self.assertNotEqual(code, 0)
                self.assertIn('VPS_SECRET_KEY asli', output)
                import base64
                key = base64.b64encode(os.urandom(32)).decode()
                with config.open('a') as f:
                    f.write('\nVPS_SECRET_KEY=' + key + '\n')
                code, output = execute(installer, app, env, {}, '--restore')
                self.assertNotEqual(code, 0)
                self.assertIn('Database zetavnc sudah ada', output)
                self.assertFalse((app / '.env').exists())
                (root / 'empty').touch()
                (root / 'mail').touch()
                code, output = execute(installer, app, env, {'Ketik LANJUT': 'LANJUT', '[L]ewati': 'L'}, '--restore')
                self.assertEqual(code, 0, output)
                self.assertNotIn(key, output)
                self.assertTrue(key in (app / '.env').read_text())
                self.assertEqual((app / 'storage/save').read_text(), 'fixture')
                self.assertEqual(len(list(recovery.glob('pending-*.csv'))), 1)
                return
            fintar = 'ft_' + 'test_' + os.urandom(12).hex()
            code, output = execute(installer, app, env, {'API key Fintar': fintar, 'Signing secret webhook Fintar': 'hiddentestvalue', 'API key SMTP2GO (tersembunyi)': 'sample-only', 'Kata sandi admin pertama (minimal 12 karakter)': PASSWORD})
            self.assertEqual(code, 0, output)
            self.assertIn('Instalasi selesai', output)
            self.assertNotIn('API key gateway', output)
            self.assertNotIn(fintar, output)
            self.assertNotIn("hiddentestvalue", output)
            self.assertIn(b"FINTAR_WEBHOOK_SECRET_TEST=hiddentestvalue", (app / ".env").read_bytes())
            self.assertNotIn(PASSWORD, output)
            config = app / '.env'
            self.assertEqual(config.stat().st_mode & 0o777, 0o640)
            before = config.read_bytes()
            self.assertIn(("FINTAR_API_KEY=" + fintar).encode(), before)
            self.assertEqual(before.count(b"\nVPS_SECRET_KEY="), 1)
            self.assertNotRegex(before, rb'(?m)^GATEWAY_API_KEY=.+')
            code, output = execute(installer, app, env, {'[L]ewati': 'L'})
            self.assertEqual(code, 0, output)
            self.assertNotIn('API key gateway', output)
            self.assertNotIn('Kata sandi admin pertama', output)
            self.assertEqual(config.read_bytes(), before)


if __name__ == '__main__':
    unittest.main()
