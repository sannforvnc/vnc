#!/bin/bash
set -euo pipefail
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
javac --release 8 -classpath deployment/freej2me.jar -d "$out" game/Orbit.java
jar cfm game/Orbit.jar game/manifest -C "$out" .
sed '/^$/d' game/manifest >game/Orbit.jad
echo MIDlet-Jar-URL: Orbit.jar >>game/Orbit.jad
echo MIDlet-Jar-Size: "$(stat -c%s game/Orbit.jar)" >>game/Orbit.jad
