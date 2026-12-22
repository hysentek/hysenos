// Chạy worker nền: systemd (Linux) hoặc launchd (macOS). Hệ khác: chạy "hysenos worker" trong terminal.
import { existsSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { appDir, home, serviceName } from "./config.mjs";
import { writePrivate } from "./files.mjs";
import { run } from "./run.mjs";

// Service không nạp shell profile, nên ghi lại PATH và các biến chỉ nơi đặt cấu hình của harness.
const KEEP_ENV = ["PATH", "HYSENOS_HOME", "CLAUDE_CONFIG_DIR", "DSH_HOME", "CODEX_HOME", "XDG_CONFIG_HOME"];
const entries = () => KEEP_ENV.filter((key) => process.env[key]).map((key) => [key, process.env[key]]);
const script = () => join(appDir(), "bin", "hysenos.mjs");

const quote = (value) => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%")}"`;
const xml = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export const systemdUnit = () => `[Unit]
Description=HysenOS worker (nhận task cho nhân sự số)
After=network-online.target

[Service]
ExecStart=${quote(process.execPath)} ${quote(script())} worker
${entries().map(([key, value]) => `Environment=${quote(`${key}=${value}`)}`).join("\n")}
Restart=on-failure
RestartSec=30
RestartPreventExitStatus=78
TimeoutStopSec=30

[Install]
WantedBy=default.target
`;

export const launchdPlist = () => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${serviceName()}</string>
<key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>${xml(script())}</string><string>worker</string></array>
<key>EnvironmentVariables</key><dict>${entries().map(([key, value]) => `<key>${key}</key><string>${xml(value)}</string>`).join("")}</dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ThrottleInterval</key><integer>30</integer>
<key>StandardOutPath</key><string>${xml(join(home(), "worker.log"))}</string>
<key>StandardErrorPath</key><string>${xml(join(home(), "worker.log"))}</string>
</dict></plist>
`;

const backends = {
  linux: {
    file: () => join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "systemd", "user", `${serviceName()}.service`),
    content: systemdUnit,
    start: () => [["systemctl", ["--user", "daemon-reload"]], ["systemctl", ["--user", "enable", serviceName()]], ["systemctl", ["--user", "restart", serviceName()]]],
    stop: () => [["systemctl", ["--user", "disable", "--now", serviceName()]]],
    running: () => run("systemctl", ["--user", "is-active", serviceName()]).out === "active",
    logs: () => `journalctl --user -u ${serviceName()} -f`,
    note: "Máy chủ không có người đăng nhập: chạy `loginctl enable-linger` để worker sống sau khi thoát phiên.",
  },
  darwin: {
    file: () => join(homedir(), "Library", "LaunchAgents", `${serviceName()}.plist`),
    content: launchdPlist,
    start() {
      run("launchctl", ["unload", this.file()]);
      return [["launchctl", ["load", "-w", this.file()]]];
    },
    stop() { return [["launchctl", ["unload", "-w", this.file()]]]; },
    running: () => /"PID"/.test(run("launchctl", ["list", serviceName()]).out),
    logs: () => `tail -f "${join(home(), "worker.log")}"`,
  },
};

/** Trình quản lý service dùng được trên máy này; container thường không có systemd. */
export function backend() {
  const service = backends[process.platform];
  if (!service) return null;
  if (process.platform === "linux" && run("systemctl", ["--user", "show-environment"]).code !== 0) return null;
  return service;
}

export function startService() {
  const service = backend();
  if (!service) return null;
  writePrivate(service.file(), service.content());
  for (const [command, args] of service.start()) {
    const result = run(command, args);
    if (result.code !== 0) throw new Error(`Không bật được service (${command} ${args.join(" ")}): ${result.out}`);
  }
  return service;
}

export function stopService() {
  const service = backend();
  if (!service || !existsSync(service.file())) return false;
  for (const [command, args] of service.stop()) run(command, args);
  unlinkSync(service.file());
  return true;
}
