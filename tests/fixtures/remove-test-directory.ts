import { realpathSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";

export async function removeTestDirectory(directory: string) {
  const work = realpathSync(resolve(import.meta.dir, "../../work"));
  const target = realpathSync(directory);
  if (dirname(target) !== work) throw new Error(`Unexpected test directory: ${target}`);

  for (let retry = 0; ; retry++) {
    try {
      rmSync(target, { recursive: true, force: true });
      return;
    } catch (error) {
      if (process.platform !== "win32" || (error as NodeJS.ErrnoException).code !== "EBUSY" || retry === 4) throw error;
      // Yield so Bun can collect prepared statements and release their SQLite file handles.
      await Bun.sleep(50 * (retry + 1));
      Bun.gc(true);
    }
  }
}
