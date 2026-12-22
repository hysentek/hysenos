// Harness cấu hình MCP bằng một file: chỉ khác đường dẫn và hình dạng mục cấu hình.
import { homedir } from "node:os";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { mcpUrl, SERVER_NAME } from "../config.mjs";
import { editJson, readText, withBlock, withoutBlock, writePrivate } from "../files.mjs";
import { run } from "../run.mjs";

const auth = (config) => ({ Authorization: `Bearer ${config.token}` });
const agentsSkills = () => join(homedir(), ".agents", "skills");

function jsonHarness({ file, section, entry, ...rest }) {
  return {
    ...rest,
    install(config) {
      editJson(file(), (data) => {
        let node = data;
        for (const key of section()) node = node[key] ??= {};
        node[SERVER_NAME] = entry(config);
      });
      return [`Mở lại ${rest.title} để nạp tool.`];
    },
    uninstall() {
      if (!existsSync(file())) return;
      editJson(file(), (data) => {
        const node = section().reduce((value, key) => value?.[key], data);
        if (node) delete node[SERVER_NAME];
      });
    },
    check: () => ({ ok: (readText(file()) ?? "").includes(`"${SERVER_NAME}"`), detail: file() }),
  };
}

const codexFile = () => join(process.env.CODEX_HOME ?? join(homedir(), ".codex"), "config.toml");

export const codex = {
  id: "codex",
  title: "Codex CLI",
  aliases: ["codex-cli"],
  skillsDir: agentsSkills,
  install(config) {
    const own = new RegExp(`^\\s*\\[\\s*mcp_servers\\.["']?${SERVER_NAME}["']?\\s*[\\].]`, "m");
    // Mục cũ do `codex mcp add` tạo: nhờ chính Codex gỡ, tránh hai mục trùng tên làm hỏng file TOML.
    if (own.test(withoutBlock(readText(codexFile()) ?? ""))) run("codex", ["mcp", "remove", SERVER_NAME]);
    const text = withoutBlock(readText(codexFile()) ?? "");
    if (own.test(text)) {
      throw new Error(`${codexFile()} đã có [mcp_servers.${SERVER_NAME}] do bạn tự thêm. Xoá mục đó (codex mcp remove ${SERVER_NAME}) rồi chạy lại.`);
    }
    writePrivate(codexFile(), withBlock(text,
      `[mcp_servers.${SERVER_NAME}]\nurl = ${JSON.stringify(mcpUrl(config))}\nhttp_headers = { Authorization = ${JSON.stringify(auth(config).Authorization)} }`));
    return ["Mở phiên Codex mới để nạp tool."];
  },
  uninstall() {
    const text = readText(codexFile());
    if (text !== null) writePrivate(codexFile(), withoutBlock(text));
  },
  check: () => ({ ok: (readText(codexFile()) ?? "").includes(`[mcp_servers.${SERVER_NAME}]`), detail: codexFile() }),
};

export const gemini = jsonHarness({
  id: "gemini-cli",
  title: "Gemini CLI",
  aliases: ["gemini"],
  skillsDir: agentsSkills,
  file: () => join(homedir(), ".gemini", "settings.json"),
  section: () => ["mcpServers"],
  entry: (config) => ({ httpUrl: mcpUrl(config), headers: auth(config) }),
});

export const cursor = jsonHarness({
  id: "cursor",
  title: "Cursor",
  aliases: [],
  skillsDir: agentsSkills,
  file: () => join(homedir(), ".cursor", "mcp.json"),
  section: () => ["mcpServers"],
  entry: (config) => ({ url: mcpUrl(config), headers: auth(config) }),
});

const opencodeDir = () => join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "opencode");
let opencodeMajor;
export const opencode = jsonHarness({
  id: "opencode",
  title: "OpenCode",
  aliases: [],
  skillsDir: () => join(opencodeDir(), "skills"),
  file: () => {
    const jsonc = join(opencodeDir(), "opencode.jsonc");
    return existsSync(jsonc) ? jsonc : join(opencodeDir(), "opencode.json");
  },
  // OpenCode 2 đặt server trong mcp.servers, bản 1 đặt thẳng trong mcp.
  section: () => {
    opencodeMajor ??= Number(/(\d+)\./.exec(run("opencode", ["--version"]).out)?.[1] ?? 1);
    return opencodeMajor >= 2 ? ["mcp", "servers"] : ["mcp"];
  },
  entry: (config) => ({ type: "remote", url: mcpUrl(config), headers: auth(config), oauth: false }),
});
