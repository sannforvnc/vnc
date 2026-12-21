#!/usr/bin/env python3
"""Exercise cleanup and guardrails using a disposable archive and a Docker mock."""
import hashlib
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest


class LiveProbeTest(unittest.TestCase):
    def test_probe_is_scoped_and_handles_failures(self):
        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)
            binpath = base / "bin"
            binpath.mkdir()
            jar = base / "Orbit.jar"
            jar.write_bytes(b"fixture game")
            archive = base / "fixture.tar.gz"
            with tarfile.open(archive, "w:gz") as tar:
                tar.add(jar, arcname="./game/Orbit.jar")
            digest = hashlib.sha256(archive.read_bytes()).hexdigest()
            script = base / "probe.sh"
            source = Path("scripts/live-emulator-probe.sh").read_text()
            script.write_text(source.replace(
                "1276be8a3d5b3af4edbdb0a2da524234785213409a5fe65bc795e5a101cff141",
                digest))

            curl = binpath / "curl"
            curl.write_text('#!/bin/bash\ncp "$PROBE_FIXTURE" "${!#}"\n')
            curl.chmod(0o755)
            docker = binpath / "docker"
            docker.write_text("""#!/bin/bash
set -eu
echo "$*" >> "$PROBE_TRACE"
case "$1" in
  info)
    if [[ "${2:-}" == --format ]]; then
      if [[ "${PROBE_MODE:-}" == nolimits ]]; then echo "false true true"
      else echo "true true true"; fi
    fi ;;
  image) [[ "${PROBE_MODE:-}" != missing ]] ;;
  create) printf '%064d\\n' 1 ;;
  start)
    cat >/dev/null
    while [[ ! -f "$PROBE_STOP" ]]; do /bin/sleep 0.02; done ;;
  exec) [[ "${PROBE_MODE:-}" != notready ]] ;;
  rm) [[ "${PROBE_MODE:-}" != rmfail ]] || exit 1; touch "$PROBE_STOP" ;;
  *) exit 1 ;;
esac
""")
            docker.chmod(0o755)
            sleep = binpath / "sleep"
            sleep.write_text("#!/bin/bash\nexec /bin/sleep 0.02\n")
            sleep.chmod(0o755)
            trace = base / "calls"
            stop = base / "stop"
            env = dict(os.environ, PATH=f"{binpath}:{os.environ['PATH']}",
                       PROBE_FIXTURE=str(archive), PROBE_TRACE=str(trace),
                       PROBE_STOP=str(stop))

            def invoke(mode=""):
                trace.unlink(missing_ok=True)
                stop.unlink(missing_ok=True)
                env["PROBE_MODE"] = mode
                return subprocess.run(["bash", str(script)], env=env, text=True,
                                      capture_output=True, timeout=20)

            result = invoke()
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("LULUS", result.stdout)
            calls = trace.read_text().splitlines()
            created = next(line for line in calls if line.startswith("create "))
            for option in ("--network none", "--read-only", "--cap-drop ALL",
                           "--memory=512m", "--cpus=0.5", "--pids-limit=128"):
                self.assertIn(option, created)
            self.assertEqual(sum(line.startswith("rm -f ") for line in calls), 1)
            self.assertTrue(all(line.split()[0] in {
                "info", "image", "create", "start", "exec", "rm"
            } for line in calls))

            result = invoke("missing")
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("image lokal", result.stderr)
            self.assertFalse(any(line.startswith(("create ", "rm "))
                                 for line in trace.read_text().splitlines()))

            result = invoke("nolimits")
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("pembatasan", result.stderr)
            self.assertFalse(any(line.startswith(("create ", "rm "))
                                 for line in trace.read_text().splitlines()))

            result = invoke("notready")
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("tidak siap", result.stderr)
            self.assertEqual(sum(line.startswith("rm -f ")
                                 for line in trace.read_text().splitlines()), 1)

            result = invoke("rmfail")
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("hapus kontainer", result.stderr)
            self.assertNotIn("LULUS", result.stdout)

            archive.write_bytes(b"tampered")
            result = invoke()
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(any(line.startswith(("create ", "rm "))
                                 for line in trace.read_text().splitlines()))


if __name__ == "__main__":
    unittest.main()
