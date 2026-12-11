import { test } from "bun:test";

test("public figure keeps original leg sprites and rejects missed profile grips before drawing", async () => {
  const regression = new URL("../library/guides/design-assets/public-sign-figure/motion/TEST.mjs", import.meta.url);
  await import(regression.href);
});
