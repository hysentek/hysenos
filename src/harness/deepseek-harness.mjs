import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { mcpUrl, SERVER_NAME } from "../config.mjs";
import { readText, withBlock, withoutBlock, writePrivate } from "../files.mjs";
import { run } from "../run.mjs";

// Token nằm ở $DSH_HOME/.env; file cấu hình của profile chỉ giữ tham chiếu ${credential:...}.
const TOKEN_REF = "HYSENOS_MCP_TOKEN";
const dshHome = () => process.env.DSH_HOME ?? join(homedir(), ".dsh");
const envPath = () => join(dshHome(), ".env");
const hasContent = (text) => text.split("\n").some((line) => line.trim() !== "" && !line.trim().startsWith("#"));

function patchFiles() {
  const root = join(dshHome(), "profiles");
  if (!existsSync(root)) return [];
  return readdirSync(root).map((name) => join(root, name, "cordis.patch.yml")).filter(existsSync);
}

/** Profile đã cài plugin hysenos thì plugin tự lo MCP; thêm patch nữa sẽ trùng tên server. */
const hasPlugin = (file) => Boolean(JSON.parse(readText(join(dirname(file), "package.json")) ?? "{}").dependencies?.hysenos);

/** headless: chạy một việc rồi thoát, nên không nối được MCP là hỏng luôn thay vì âm thầm chạy thiếu tool. */
export const patchBlock = (config, headless) => `- insert:
    - id: hysenos-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      inject: [credentials]
      config:
        serverName: ${SERVER_NAME}
        transport: streamable-http
        url: ${JSON.stringify(mcpUrl(config))}
        expandTemplates: true
        failOnStartupError: ${Boolean(headless)}
        headers:
          Authorization: 'Bearer \${credential:${TOKEN_REF}}'${headless ? HEADLESS_CREDENTIALS : ""}`;

const HEADLESS_CREDENTIALS = `
# Profile headless mặc định tắt kho khoá; cần bật để đọc token HysenOS và khoá model đã lưu trong giao diện web.
- id: credentials
  disabled: false`;

/** Patch của DSH là một mảng YAML ở gốc; "[]" là mảng rỗng, phải bỏ trước khi thêm mục dạng khối. */
export function addPatch(text, config, headless = false) {
  const base = withoutBlock(text).split("\n").filter((line) => !/^\[\s*\]\s*$/.test(line)).join("\n");
  const first = base.split("\n").find((line) => line.trim() !== "" && !line.trim().startsWith("#"));
  if (first !== undefined && !/^-(\s|$)/.test(first)) throw new Error("cordis.patch.yml không ở dạng danh sách khối, không tự sửa.");
  return withBlock(base, patchBlock(config, headless));
}

export function removePatch(text) {
  const rest = withoutBlock(text);
  return hasContent(rest) ? rest : `${rest.trimEnd()}${rest.trim() === "" ? "" : "\n"}[]\n`;
}

export default {
  id: "deepseek-harness",
  title: "DeepSeek Harness",
  aliases: ["dsh", "deepseek"],
  skillsDir: () => join(dshHome(), "skills"),
  install(config) {
    if (run("dsh", ["--version"]).missing) throw new Error("Không thấy lệnh `dsh`. Cài DeepSeek Harness trước.");
    // Lệnh này để DSH tự tạo profile headless (worker dùng) và web nếu chưa có.
    for (const profile of ["headless", "web"]) {
      if (!existsSync(join(dshHome(), "profiles", profile, "cordis.patch.yml"))) run("dsh", ["--profile", profile, "--dump-config"]);
    }
    const files = patchFiles();
    if (files.length === 0) throw new Error(`Không thấy profile nào trong ${join(dshHome(), "profiles")}. Chạy \`dsh web\` một lần rồi cài lại.`);
    const updates = files.filter((file) => !hasPlugin(file)).map((file) => {
      try {
        return [file, addPatch(readText(file), config, basename(dirname(file)) === "headless")];
      } catch (err) {
        throw new Error(`${file}: ${err.message}`);
      }
    });
    writePrivate(envPath(), withBlock(readText(envPath()) ?? "", `${TOKEN_REF}=${config.token}`));
    for (const [file, text] of updates) writePrivate(file, text);
    return ["Khởi động lại DeepSeek Harness đang chạy để nạp tool."];
  },
  uninstall() {
    for (const file of patchFiles()) {
      const text = readText(file);
      if (withoutBlock(text) !== text) writePrivate(file, removePatch(text));
    }
    const env = readText(envPath());
    if (env !== null) writePrivate(envPath(), withoutBlock(env));
  },
  check() {
    const files = patchFiles();
    const ready = files.filter((file) => hasPlugin(file) || readText(file).includes("hysenos-mcp"));
    return { ok: ready.length > 0 && (readText(envPath()) ?? "").includes(TOKEN_REF), detail: `${ready.length}/${files.length} profile đã cấu hình` };
  },
  worker: {
    // DSH vẫn chạy tiếp khi MCP không nạp được; worker phải dừng lượt đó ngay.
    fatal: /^hysenos-mcp \(/m,
    // Tham số riêng đứng trước: tuỳ chọn của launcher (--patch) phải nằm ngay sau tên profile.
    command: (settings) => ["dsh", ["headless", ...(settings.args ?? []), "--approval-policy", "never", "-"]],
  },
};
