import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../integrations/piper/", import.meta.url);
const interpreter = fileURLToPath(new URL(process.platform === "win32" ? "venv/Scripts/python.exe" : "venv/bin/python", root));
if (!existsSync(interpreter)) {
  process.stderr.write("未安装 Piper。请在 PowerShell 运行 ./scripts/dependencies.ps1 -Install -Scope Voice。\n");
  process.exit(1);
}
const result = spawnSync(interpreter, ["-I", "-B", "-X", "utf8", fileURLToPath(new URL("voice.py", root)), "speak", ...process.argv.slice(2)], {
  stdio: "inherit", windowsHide: true,
});
if (result.error) process.stderr.write(`Piper: ${result.error.message}\n`);
process.exitCode = result.status ?? 1;

