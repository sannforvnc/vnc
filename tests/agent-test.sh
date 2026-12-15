#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
emu=$PWD/deployment/freej2me.jar
javac -cp "$emu" -d "$work" tests/AgentTest.java
java -cp "$emu:$work" javax.microedition.lcdui.AgentTest
javac --release 8 -cp "$emu" -d "$work" tests/InputProbe.java
sed 's/Orbit/InputProbe/g' game/manifest >"$work/manifest"
cd "$work"
jar cfm probe.jar manifest InputProbe*.class
# Isolate the fixed loopback port from other tests and never execute a MIDlet as root.
sudo unshare -n bash -c 'ip link set lo up; exec runuser -u "$1" -- xvfb-run -a bash -s -- "$2"' _ "$(id -un)" "$emu" <<'PROBE'
set -eu
java -jar "$1" "file://$PWD/probe.jar" 240 320 1 >probe.log 2>&1 &
pid=$!
trap 'kill "$pid" || true' EXIT
python3 - <<'PY'
import json,socket,time
for i in range(60):
    if 'Create Canvas' in open('probe.log').read():break
    time.sleep(.1)
else: raise RuntimeError('fixture failed to start')
time.sleep(.4)
with socket.create_connection(('127.0.0.1',5901),timeout=3) as s:
    f=s.makefile('rb')
    def send(raw):
        s.sendall(raw+b'\n')
        return json.loads(f.readline(4096))
    assert send(b'{"sample":"0,0,2956ab,login"}')['signal']=='login'
    for key,expected in [(50,'disconnect'),(49,'revive')]:
        assert send(b'{"key":%d}'%key)['ok']
        time.sleep(.25)
        assert send(b'{"status":true}')['signal']==expected
    s.sendall(b'{"invalid":1}\n')
    assert f.read(1)==b''
PY
PROBE
