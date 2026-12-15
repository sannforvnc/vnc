#!/bin/bash
# Run from the checkout after bash deployment/scripts/emulator.sh --jar-only.
set -euo pipefail
if [[ ${1:-} != --isolated ]]; then
  [[ $EUID != 0 ]]
  exec sudo unshare -n bash -c 'set -e; ip link set lo up; ip addr add 192.0.2.1/32 dev lo; exec runuser -u "$1" -- bash tests/connector-test.sh --isolated' _ "$(id -un)"
fi
[[ $EUID != 0 ]]
root=$PWD
emu=$root/deployment/freej2me.jar
work=$(mktemp -d)
trap 'if [[ -n ${server:-} ]]; then kill "$server" 2>/dev/null || true; fi; rm -rf "$work"' EXIT
cd "$work"
javac --release 8 -cp "$emu" -d . "$root/tests/NetworkProbe.java"
sed 's/Orbit/NetworkProbe/g' "$root/game/manifest" > manifest
jar cfm probe.jar manifest NetworkProbe.class
python3 - <<'PY' &
from http.server import BaseHTTPRequestHandler, HTTPServer
from socketserver import TCPServer, StreamRequestHandler
from threading import Thread
import struct
class Echo(StreamRequestHandler):
    def handle(self):
        number, = struct.unpack('>i', self.rfile.read(4))
        self.wfile.write(struct.pack('>i', number + 1))
class List(BaseHTTPRequestHandler):
    def do_GET(self):
        assert self.path == '/servers'
        self.send_response(200)
        self.send_header('X-Test', '7')
        self.end_headers()
        address = b'socket://192.0.2.1:18081'
        self.wfile.write(struct.pack('>H', len(address)) + address)
    def do_POST(self):
        assert self.path == '/reply' and self.headers['X-Test'] == 'yes'
        assert self.rfile.read(4) == struct.pack('>i', 17)
        self.send_response(204)
        self.end_headers()
with TCPServer(('192.0.2.1',18081),Echo) as tcp, HTTPServer(('192.0.2.1',18080),List) as http:
    Thread(target=tcp.serve_forever,daemon=True).start()
    open('ready','w').close()
    http.serve_forever()
PY
server=$!
for i in {1..50}; do [[ ! -f ready ]] || break; sleep .1; done
[[ -f ready ]]
timeout 25 xvfb-run -a java -Xmx192m -jar "$emu" "file://$work/probe.jar" 240 320 1 | tee result
grep -Fxq ZETA_PROBE_OK result
