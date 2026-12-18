// Keep worker stdin queued in the pipe while verifying the local host.
import { networkReady } from "./egress.js";
import { workerAllows, gameLimits, offlineLimits } from "./docker-command.js";
const args = process.argv.slice(2);
if (!workerAllows(args) || args[0] !== "run" || args[5] !== "zeta-game")
  process.exit(1);
if (!(await networkReady())) {
  args.splice(4, gameLimits.length, ...offlineLimits);
  process.stderr.write("ZETA_EGRESS_OFFLINE\n");
}
if (process.env.ZETA_DISPLAY)
  args.splice(4, 0, "--init", "-v", process.env.ZETA_DISPLAY);
process.execve("/usr/bin/docker", ["docker", ...args], process.env);
