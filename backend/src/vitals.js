import { availableParallelism, loadavg, totalmem } from "node:os";
import { statfsSync } from "node:fs";
export function vitals() {
  const { blocks, bsize, bavail } = statfsSync("/");
  return {
    cpu: availableParallelism(),
    load: +loadavg()[0].toFixed(2),
    ram: totalmem(),
    disk: blocks * bsize,
    diskFree: bavail * bsize,
  };
}
