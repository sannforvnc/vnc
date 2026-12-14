import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { stat } from "node:fs/promises";
import { check, query } from "./db.js";
let running = false;
export async function backup() {
  check(!running, "Pencadangan sedang berjalan", 409);
  check(
    !process.env.DATABASE_URL,
    "Backup portal memerlukan PostgreSQL lokal bawaan",
    409,
  );
  running = true;
  try {
    const [job] = await query(
      "insert into backup_jobs(status) values('Running') returning id",
    );
    try {
      const { stdout } = await promisify(execFile)(
        "deployment/scripts/backup.sh",
        [],
        { timeout: 600000 },
      );
      const info = await stat(stdout.trim());
      await query(
        "update backup_jobs set status='Completed',bytes=$2 where id=$1",
        [job.id, info.size],
      );
    } catch (e) {
      await query("update backup_jobs set status='Failed' where id=$1", [
        job.id,
      ]);
      throw e;
    }
    return { id: job.id };
  } finally {
    running = false;
  }
}
