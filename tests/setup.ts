// Test preload (see bunfig.toml): tests create their temporary databases and fixtures under
// the project-local, git-ignored `work/` directory. Make sure it exists before any mkdtemp.
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

mkdirSync(resolve(import.meta.dir, "../work"), { recursive: true });
