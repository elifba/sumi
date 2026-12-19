import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

const root = ".local/var/js";
mkdirSync(root, { recursive: true });
// Keep the install manifest out of the parent chain of the emitted ESM package.
const stage = mkdtempSync(join(root, "npm."));
try {
  for (const name of ["package.json", "package-lock.json"]) copyFileSync(name, join(stage, name));
  execFileSync("npm", ["ci", "--no-bin-links", "--no-audit", "--no-fund"], { cwd: stage, stdio: "inherit" });
  const destination = join(root, "node_modules");
  rmSync(destination, { recursive: true, force: true });
  renameSync(join(stage, "node_modules"), destination);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
