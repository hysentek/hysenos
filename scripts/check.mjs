// Kiểm cú pháp và chặn token thật lọt vào repo/gói npm.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const files = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if ([".git", "node_modules"].includes(entry.name)) continue;
    const path = join(dir, entry.name);
    entry.isDirectory() ? walk(path) : files.push(path);
  }
};
walk(".");
let failed = false;
for (const file of files) {
  if (file.endsWith(".mjs")) execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });
  const found = readFileSync(file, "utf8").match(/hys_(?:pat_)?[A-Za-z0-9_-]{24,}|gh[pousr]_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9_-]{24,}/);
  if (found) {
    console.error(`${file}: có chuỗi giống token (${found[0].slice(0, 10)}…)`);
    failed = true;
  }
}
if (failed) process.exit(1);
console.log(`Đã kiểm ${files.length} file.`);
