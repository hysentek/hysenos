import { spawnSync } from "node:child_process";

/** Chạy lệnh ngắn, trả { code, out, missing }. Không dùng shell (trừ .cmd trên Windows). */
export function run(command, args, options = {}) {
  const win = process.platform === "win32";
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 90_000, shell: win, windowsHide: true, ...options });
  return {
    code: result.status ?? 1,
    out: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim(),
    missing: result.error?.code === "ENOENT",
  };
}
