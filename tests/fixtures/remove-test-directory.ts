import { realpathSync, rmSync } from "node:fs";
import { ownsTestDirectory } from "../../scripts/lib/test-work.mjs";

export async function removeTestDirectory(directory: string) {
  const target = realpathSync(directory);
  if (!ownsTestDirectory(target)) throw new Error(`Unexpected test directory: ${target}`);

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
