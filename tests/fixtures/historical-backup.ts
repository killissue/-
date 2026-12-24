import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../../runtime/application";

export async function openHistoricalFixture(root: string, directory: string) {
  const app = await createApplication(root, directory, false);
  try {
    const json = readFileSync(resolve(root, "tests/fixtures/synthetic-legacy-export.json"), "utf8");
    await app.call("importAll", { json });
    return app;
  } catch (error) {
    app.reader.raw.close(); app.raw.close();
    throw error;
  }
}
