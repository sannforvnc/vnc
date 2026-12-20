"""Check the actual DNS preflight against synthetic address records."""
import os
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parent.parent
source = (ROOT / "deployment/scripts/install-fresh-server.sh").read_text()
preflight = source.split("python3 - \"$public_ip\" <<'PY'\n", 1)[1].split("\nPY\n", 1)[0]
mock = """
import socket, os
def lookup(name, *args):
    records = ['49.128.191.56']
    if os.environ['DNS_CASE'] == 'wrong' and name.startswith('admin.'):
        records = ['49.128.191.176']
    if os.environ['DNS_CASE'] == 'ipv6':
        records.append('2001:4860:4860::8888')
    if os.environ['DNS_CASE'] == 'missing':
        raise socket.gaierror()
    return [(None,None,None,None,(address,0)) for address in records]
socket.getaddrinfo = lookup
"""


class DnsTest(unittest.TestCase):
    def test_public_exact_addresses(self):
        for case, ip, expected in [
            ("ok", "49.128.191.56", 0),
            ("wrong", "49.128.191.56", 1),
            ("ipv6", "49.128.191.56", 1),
            ("missing", "49.128.191.56", 1),
            ("ok", "127.0.0.1", 1),
        ]:
            with self.subTest(case=case, ip=ip):
                proc = subprocess.run([sys.executable, "-c", mock + preflight, ip],
                                      env=dict(os.environ, DNS_CASE=case),
                                      capture_output=True, text=True)
                self.assertEqual(proc.returncode, expected, proc.stderr)


if __name__ == "__main__":
    unittest.main()
