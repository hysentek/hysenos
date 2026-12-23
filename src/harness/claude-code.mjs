import { homedir } from "node:os";
import { join } from "node:path";
import { mcpUrl, SERVER_NAME } from "../config.mjs";
import { run } from "../run.mjs";

const claude = (allowed, args = []) => ["claude", ["-p", "--permission-mode", "dontAsk", "--allowedTools", allowed.join(","), ...args]];

const remove = () => run("claude", ["mcp", "remove", SERVER_NAME, "--scope", "user"]);

export default {
  id: "claude-code",
  title: "Claude Code",
  aliases: ["claude"],
  skillsDir: () => join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "skills"),
  install(config) {
    if (run("claude", ["--version"]).missing) throw new Error("Không thấy lệnh `claude`. Cài Claude Code trước: https://code.claude.com");
    remove();
    const added = run("claude", ["mcp", "add", "--transport", "http", "--scope", "user", SERVER_NAME, mcpUrl(config),
      "--header", `Authorization: Bearer ${config.token}`]);
    if (added.code !== 0) throw new Error(`claude mcp add lỗi: ${added.out.replaceAll(config.token, "***")}`);
    return ["Mở phiên Claude Code mới (hoặc gõ /mcp) để nạp tool."];
  },
  uninstall: () => void remove(),
  check() {
    const result = run("claude", ["mcp", "get", SERVER_NAME]);
    return { ok: /Connected/.test(result.out), detail: /Status:\s*(.+)/.exec(result.out)?.[1] ?? "chưa có server hysen-os" };
  },
  worker: {
    // dontAsk: tool nào không nằm trong danh sách cho phép thì bị từ chối, không treo chờ người bấm.
    command: (settings) => claude([`mcp__${SERVER_NAME}`, "Skill(hysenos)", ...(settings.allow ?? [])], settings.args),
    // Chỉ đúng các tool HysenOS này, bỏ cả --allow và tham số riêng của người dùng. --tools "" tắt mọi tool có sẵn.
    limited: (_settings, tools) => claude(tools.map((tool) => `mcp__${SERVER_NAME}__${tool}`), ["--tools", ""]),
  },
};
