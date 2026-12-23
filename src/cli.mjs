import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { getMe, listTools } from "./api.mjs";
import { appDir, checkToken, configPath, DEFAULT_URL, home, loadConfig, maskToken, mcpUrl, normalizeUrl, requireConfig, saveConfig, SERVER_NAME } from "./config.mjs";
import { pollEvents, sleep, websocketFeed } from "./feed.mjs";
import { findHarness, HARNESSES } from "./harness/index.mjs";
import { backend, startService, stopService } from "./service.mjs";
import { cursorOf, startWorker, workerPid } from "./worker.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const VERSION = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;

const HELP = `hysenos ${VERSION}: đưa HysenOS vào AI agent harness bằng một lệnh.

Dùng:
  npx hysenos install <harness...>   Cài MCP + skill, hỏi token (PAT) rồi xong
  npx hysenos doctor                 Kiểm tra token, kết nối MCP, harness, worker
  npx hysenos login                  Thay token cho mọi harness đã cài
  npx hysenos worker                 Chạy worker trong terminal này
  npx hysenos service start|stop     Bật hoặc tắt worker chạy nền
  npx hysenos listen                 In sự kiện mới ra stdout, mỗi dòng một JSON
  npx hysenos config                 In cấu hình MCP để dán tay (có token)
  npx hysenos uninstall [harness...] Gỡ; không ghi tên thì gỡ hết, xoá cả token

Harness: ${HARNESSES.map((harness) => harness.id).join(", ")}

Tuỳ chọn khi install:
  --mode websocket|polling|none  Bật worker nền tự xử lý task, chat, email (mặc định: hỏi, hoặc none)
  --url <địa chỉ>                Mặc định ${DEFAULT_URL}
  --token <token>                Hoặc biến HYSENOS_TOKEN, hoặc dán khi được hỏi (nên dùng)
  --toolsets task,chat,mail      Chỉ nạp vài nhóm tool cho nhẹ ngữ cảnh (cần HysenOS hỗ trợ)

Tuỳ chọn worker (lưu lại khi dùng với install, worker, service start):
  --mode websocket|polling       Giữ kết nối, hoặc hỏi định kỳ
  --no-chat, --no-mail           Không tự trả lời tin nhắn, không tự xử lý email (--chat, --mail để bật lại)
  --interval <giây>              Chu kỳ polling, mặc định 60, tối thiểu 15
  --once                         Kiểm tra một lượt rồi thoát (dùng với cron)
  --harness <tên>                Harness làm việc: claude-code hoặc deepseek-harness
  --allow "Bash,Read,Write"      Cho Claude Code dùng thêm tool ngoài HysenOS
  --cwd <thư mục>                Nơi harness làm việc, mặc định ~/.hysenos/workspace
  --timeout <phút>               Giới hạn mỗi lượt, mặc định 30
  --command <lệnh>               Dùng lệnh riêng thay harness (nhận prompt qua stdin)
  --arg=<tham số>                Thêm tham số cho lệnh harness (lặp lại được)`;

const OPTIONS = {
  mode: { type: "string" }, url: { type: "string" }, token: { type: "string" }, toolsets: { type: "string" },
  interval: { type: "string" }, once: { type: "boolean" }, harness: { type: "string" }, allow: { type: "string" },
  chat: { type: "boolean" }, mail: { type: "boolean" }, cwd: { type: "string" }, timeout: { type: "string" }, command: { type: "string" }, arg: { type: "string", multiple: true },
  help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" },
};

const interactive = () => Boolean(process.stdin.isTTY && process.stderr.isTTY);

/** Hỏi token mà không hiện ký tự ra màn hình. */
async function askSecret(question) {
  const input = process.stdin;
  process.stderr.write(question);
  input.setRawMode(true);
  input.setEncoding("utf8");
  input.resume();
  let value = "";
  try {
    return await new Promise((done, reject) => {
      const onData = (chunk) => {
        // Bỏ dấu "bracketed paste" mà một số terminal thêm quanh nội dung dán.
        for (const char of chunk.replaceAll(/\x1b\[20[01]~/g, "")) {
          if (char === "\r" || char === "\n") { input.off("data", onData); return done(value); }
          if (char === "\x03") { input.off("data", onData); return reject(new Error("Đã huỷ.")); }
          value = char === "\x7f" || char === "\b" ? value.slice(0, -1) : value + char;
        }
      };
      input.on("data", onData);
    });
  } finally {
    input.setRawMode(false);
    input.pause();
    process.stderr.write("\n");
  }
}

async function ask(question) {
  const reader = createInterface({ input: process.stdin, output: process.stderr });
  try { return (await reader.question(question)).trim(); } finally { reader.close(); }
}

async function readToken(options, url) {
  if (options.token) {
    console.error("Lưu ý: --token để lại token trong lịch sử shell. Lần sau nên dán khi được hỏi.");
    return checkToken(options.token);
  }
  if (process.env.HYSENOS_TOKEN) return checkToken(process.env.HYSENOS_TOKEN);
  if (interactive()) return checkToken(await askSecret(`Dán token HysenOS (tạo tại ${url}, mục Personal Access Token; không hiện ra màn hình): `));
  throw new Error("Thiếu token. Đặt biến HYSENOS_TOKEN hoặc chạy trong terminal để được hỏi.");
}

const number = (value, name, min) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min) throw new Error(`${name} phải là số nguyên từ ${min} trở lên.`);
  return parsed;
};

/** Gộp tuỳ chọn dòng lệnh vào cấu hình worker đã lưu. */
export function workerSettings(saved = {}, options, harnesses = []) {
  const next = { ...saved };
  if (options.mode) {
    const mode = { ws: "websocket", websocket: "websocket", poll: "polling", polling: "polling", schedule: "polling" }[options.mode];
    if (!mode) throw new Error(`--mode phải là websocket hoặc polling, không phải "${options.mode}".`);
    next.mode = mode;
  }
  next.mode ??= "websocket";
  if (options.interval) next.interval_seconds = number(options.interval, "--interval", 15);
  if (options.timeout) next.timeout_minutes = number(options.timeout, "--timeout", 1);
  if (options.allow !== undefined) next.allow = options.allow.split(",").map((item) => item.trim()).filter(Boolean);
  if (options.chat !== undefined) next.chat = options.chat;
  if (options.mail !== undefined) next.mail = options.mail;
  if (options.cwd) next.cwd = resolve(options.cwd);
  if (options.command) next.command = options.command;
  if (options.arg) next.args = options.arg;
  if (options.harness) {
    next.harness = findHarness(options.harness).id;
    if (!options.command) delete next.command;
  }
  if (!next.command) {
    next.harness ??= harnesses.find((id) => findHarness(id).worker);
    if (!next.harness || !findHarness(next.harness).worker) {
      throw new Error("Worker tự chạy được với claude-code và deepseek-harness. Harness khác: dùng --command <lệnh nhận prompt qua stdin>.");
    }
  }
  return next;
}

const principalOf = (me) => ({ id: me.principal.id, name: me.principal.display_name, handle: me.principal.handle });

/** Chép CLI về ~/.hysenos/app để worker nền không phụ thuộc cache của npx. */
function installApp() {
  const target = appDir();
  if (resolve(ROOT) === resolve(target)) return;
  const temp = `${target}.new`;
  rmSync(temp, { recursive: true, force: true });
  mkdirSync(temp, { recursive: true, mode: 0o700 });
  for (const item of ["bin", "src", "skills", "package.json"]) cpSync(join(ROOT, item), join(temp, item), { recursive: true });
  rmSync(target, { recursive: true, force: true });
  renameSync(temp, target);
}

function installInto(harness, config) {
  const notes = harness.install(config);
  cpSync(join(ROOT, "skills", "hysenos"), join(harness.skillsDir(), "hysenos"), { recursive: true });
  return notes;
}

async function install(names, options) {
  if (names.length === 0) throw new Error(`Ghi tên harness cần cài, ví dụ: npx hysenos install claude-code. Đang có: ${HARNESSES.map((harness) => harness.id).join(", ")}.`);
  const harnesses = [...new Set(names.map(findHarness))];
  const saved = loadConfig();
  const url = normalizeUrl(options.url ?? saved?.url ?? DEFAULT_URL);
  // Kiểm tra tuỳ chọn trước khi hỏi token để không báo lỗi muộn.
  const ids = harnesses.map((harness) => harness.id);
  const allIds = [...new Set([...(saved?.harnesses ?? []), ...ids])];
  const wantsMode = options.mode && options.mode !== "none";
  if (wantsMode) workerSettings(saved?.worker, options, ids);

  const config = { ...saved, url, token: await readToken(options, url), harnesses: allIds };
  if (options.toolsets !== undefined) config.toolsets = options.toolsets;
  config.principal = principalOf(await getMe(config));
  const tools = await listTools(config, mcpUrl(config).slice(url.length));
  console.log(`✓ Token đúng: ${config.principal.name} (@${config.principal.handle}), dùng được ${tools.length} tool.`);

  installApp();
  saveConfig(config);
  const notes = [];
  for (const harness of harnesses) {
    notes.push(...installInto(harness, config));
    console.log(`✓ ${harness.title}: đã cài MCP server "${SERVER_NAME}" và skill "hysenos".`);
  }
  const stale = allIds.filter((id) => !ids.includes(id));
  if (stale.length > 0 && saved.token !== config.token) {
    for (const id of stale) installInto(findHarness(id), config);
    console.log(`✓ Đã cập nhật token cho: ${stale.join(", ")}.`);
  }

  let mode = options.mode;
  if (!mode && interactive() && !saved?.worker && ids.some((id) => findHarness(id).worker)) {
    const answer = await ask("Tự làm task được giao, trả lời tin nhắn và xử lý email (chạy nền)?\n  1) Không, chỉ cài tool  2) WebSocket (nhận ngay)  3) Polling (hỏi định kỳ)\nChọn [1]: ");
    mode = { 2: "websocket", 3: "polling" }[answer] ?? "none";
  }
  const start = mode && mode !== "none";
  if (start) enableWorker({ ...options, mode, harness: options.harness ?? ids.find((id) => findHarness(id).worker) });
  else if (saved?.worker && backend()?.running()) startService(); // nạp token mới cho worker đang chạy

  for (const note of new Set(notes)) console.log(`→ ${note}`);
  console.log('→ Thử ngay trong harness: "liệt kê việc của tôi trong HysenOS".');
  if (start) await launchWorker();
}

async function login(options) {
  const config = requireConfig();
  await install(config.harnesses, { url: options.url, token: options.token, mode: config.worker ? undefined : "none" });
}

function uninstall(names) {
  const config = loadConfig();
  const all = names.length === 0;
  const targets = all ? (config?.harnesses ?? []).map(findHarness) : names.map(findHarness);
  const remaining = (config?.harnesses ?? []).filter((id) => !targets.some((harness) => harness.id === id));
  if ((all || (config?.worker && !config.worker.command && !remaining.includes(config.worker.harness))) && stopService()) console.log("✓ Đã tắt worker nền.");
  const keepSkills = new Set(remaining.map((id) => findHarness(id).skillsDir()));
  for (const harness of targets) {
    harness.uninstall();
    if (!keepSkills.has(harness.skillsDir())) rmSync(join(harness.skillsDir(), "hysenos"), { recursive: true, force: true });
    console.log(`✓ Đã gỡ khỏi ${harness.title}.`);
  }
  if (all) {
    for (const item of ["app", "config.json", "state.json", "logs", "worker.log", "worker.lock"]) rmSync(join(home(), item), { recursive: true, force: true });
    console.log(`✓ Đã xoá token trên máy. Thư mục làm việc của worker (nếu có) còn ở ${join(home(), "workspace")}.`);
    console.log("→ Không dùng nữa thì thu hồi token trong HysenOS.");
  } else if (config) saveConfig({ ...config, harnesses: remaining });
}

async function doctor() {
  const config = requireConfig();
  let bad = 0;
  const line = (ok, text) => { if (!ok) bad++; console.log(`${ok ? "✓" : "✗"} ${text}`); };
  console.log(`HysenOS ${config.url}, token ${maskToken(config.token)}, cấu hình ${configPath()}`);
  try {
    const me = principalOf(await getMe(config));
    line(true, `Tài khoản: ${me.name} (@${me.handle})`);
    const tools = await listTools(config, mcpUrl(config).slice(config.url.length));
    line(tools.includes("task_list"), `MCP: ${tools.length} tool${tools.includes("task_list") ? "" : ", thiếu task_list. Nhờ quản trị gán vị trí/quyền cho tài khoản"}`);
  } catch (err) {
    line(false, err.message);
  }
  for (const id of config.harnesses) {
    const harness = findHarness(id);
    const result = harness.check();
    line(result.ok, `${harness.title}: ${result.detail}`);
    line(existsSync(join(harness.skillsDir(), "hysenos", "SKILL.md")), `${harness.title}: skill hysenos`);
  }
  if (config.worker) {
    const running = workerPid() !== null;
    line(running, `Worker (${config.worker.mode}, ${config.worker.command ?? config.worker.harness}): ${running ? "đang chạy" : "không chạy"}`);
  } else console.log("- Worker nền: chưa bật (npx hysenos service start --mode websocket)");
  return bad === 0 ? 0 : 1;
}

function abortOnSignal() {
  const controller = new AbortController();
  for (const name of ["SIGINT", "SIGTERM"]) process.once(name, () => controller.abort());
  return controller.signal;
}

async function worker(options) {
  const config = requireConfig();
  const settings = workerSettings(config.worker, options, config.harnesses);
  await startWorker({ config, settings, once: options.once, signal: abortOnSignal() });
}

async function service([action], options) {
  if (action === "stop") {
    const config = loadConfig();
    const stopped = stopService();
    if (config?.worker) {
      delete config.worker;
      saveConfig(config);
    }
    console.log(stopped ? "✓ Đã tắt worker nền." : "Worker nền chưa bật.");
    return;
  }
  if (action !== "start") throw new Error("Dùng: npx hysenos service start | stop");
  enableWorker(options);
  await launchWorker();
}

function enableWorker(options) {
  const config = requireConfig();
  config.worker = workerSettings(config.worker, options, config.harnesses);
  installApp();
  saveConfig(config);
}

/** Bật service nền; máy không có trình quản lý service (container, Windows) thì chạy luôn trong tiến trình này. */
async function launchWorker() {
  const config = requireConfig();
  const started = startService();
  if (!started) {
    console.log("✓ Không có trình quản lý service (container hoặc Windows) nên worker chạy ngay tại đây. Giữ tiến trình này chạy.");
    return worker({});
  }
  console.log(`✓ Worker nền đã bật: ${config.worker.mode}, dùng ${config.worker.command ?? config.worker.harness}. Tự xử lý: ${["task", config.worker.chat !== false && "tin nhắn", config.worker.mail !== false && "email"].filter(Boolean).join(", ")}.`);
  console.log(`→ Xem nhật ký: ${started.logs()}`);
  if (started.note) console.log(`→ ${started.note}`);
}

async function listen(options) {
  const config = requireConfig();
  const mode = workerSettings({}, { mode: options.mode, command: "-" }).mode;
  const signal = abortOnSignal();
  const cursor = cursorOf({ last_seq: null, save() {} });
  const print = (data) => console.log(JSON.stringify(data));
  const onEvent = (event) => print({ seq: event.seq, type: event.type, at: event.at, actor: event.actor?.handle ?? event.actor_id, payload: event.payload });
  if (mode === "websocket") {
    await websocketFeed({ config, cursor, onEvent, signal, onReady: () => print({ op: "connected", as: config.principal?.handle }) });
    return;
  }
  const interval = options.interval ? number(options.interval, "--interval", 15) : 60;
  while (!signal.aborted) {
    await pollEvents({ config, cursor, onEvent }).catch((err) => {
      if (err.status === 401 || err.status === 403) throw err;
      console.error(err.message);
    });
    await sleep(interval * 1000, signal);
  }
}

function printConfig() {
  const config = requireConfig();
  console.error("Đoạn dưới có token, đừng dán vào repo hay chat.");
  console.log(JSON.stringify({ mcpServers: { [SERVER_NAME]: { type: "http", url: mcpUrl(config), headers: { Authorization: `Bearer ${config.token}` } } } }, null, 2));
}

export async function main(argv) {
  const { values: options, positionals: [command, ...rest] } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, allowNegative: true });
  if (options.version) return void console.log(VERSION);
  if (options.help || !command) return void console.log(HELP);
  switch (command) {
    case "install": return install(rest, options);
    case "login": return login(options);
    case "uninstall": return uninstall(rest);
    case "doctor": case "status": return doctor();
    case "worker": return worker(options);
    case "service": return service(rest, options);
    case "listen": return listen(options);
    case "config": return printConfig();
    default: throw new Error(`Không có lệnh "${command}". Xem: npx hysenos --help`);
  }
}
