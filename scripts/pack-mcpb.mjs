// Build a Claude Desktop extension (.mcpb): node scripts/pack-mcpb.mjs
// Output: build/linkeddata-lt-<version>.mcpb
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const out = "build/mcpb";
const run = (cmd, cwd = ".") => execSync(cmd, { cwd, stdio: "inherit", shell: true });

run("npm run build");
rmSync("build", { recursive: true, force: true });
mkdirSync(`${out}/server`, { recursive: true });
for (const f of ["dist", "resources", "package.json", "package-lock.json", "LICENSE"]) {
  cpSync(f, `${out}/server/${f}`, { recursive: true });
}
run("npm ci --omit=dev --ignore-scripts", `${out}/server`);

const manifest = JSON.parse(readFileSync("mcpb/manifest.json", "utf8"));
manifest.version = pkg.version; // keep the extension version in step with package.json
writeFileSync(`${out}/manifest.json`, JSON.stringify(manifest, null, 2));

run(`npx mcpb validate ${out}/manifest.json`);
run(`npx mcpb pack ${out} build/linkeddata-lt-${pkg.version}.mcpb`);
