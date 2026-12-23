// Plugin HysenOS cho DeepSeek Harness: đăng ký MCP server, skill, và (nếu bật) tự xử lý task, tin nhắn, email mới.
// Mỗi việc chạy trong một phiên riêng, người dùng mở xem được trong giao diện.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setApprovalPolicy } from "@deepseek-ai/dsh-user-approval";
import Schema from "@deepseek-ai/schemastery";
import { getMe } from "../src/api.mjs";
import { checkToken, DEFAULT_URL, home, normalizeUrl, SERVER_NAME } from "../src/config.mjs";
import { sleep } from "../src/feed.mjs";
import { startWorker } from "../src/worker.mjs";
import { runInSession, skillFrom } from "./session.mjs";

export const TOKEN_REF = "HYSENOS_TOKEN";

export const name = "hysenos";
export const inject = ["credentials", "mcpManager", "skills", "sessionController"];
export const Config = Schema.object({
  url: Schema.string().default(DEFAULT_URL).volatile(),
  mode: Schema.union(["off", "websocket", "polling"]).default("off").volatile(),
  chat: Schema.boolean().default(true).volatile(),
  mail: Schema.boolean().default(true).volatile(),
  intervalSeconds: Schema.number().step(1).min(15).default(60).volatile(),
  timeoutMinutes: Schema.number().step(1).min(1).default(30).volatile(),
  workspace: Schema.string().default("").volatile(),
});

export function apply(ctx, config) {
  const logger = ctx.logger;
  ctx.effect(() => ctx.skills.register(skillFrom(readFileSync(new URL("../skills/hysenos/SKILL.md", import.meta.url), "utf8"))), "hysenos: skill");

  // Plugin có trang cấu hình riêng (dsh/client.js), không cần biểu mẫu tự sinh.
  ctx.inject(["settings"], (inner) => { inner.effect(() => inner.settings.configure({ auto: false }, ctx.fiber)); });

  let running = null; // { stop, done }
  let server = null; // { url, dispose }
  let disposed = false;
  let queue = Promise.resolve();

  function mountServer(url) {
    if (server?.url === url) return;
    server?.dispose();
    server = null;
    const dispose = ctx.mcpManager.register(SERVER_NAME, {
      transport: "streamable-http",
      url: `${url}/mcp`,
      headers: { Authorization: `Bearer \${credential:${TOKEN_REF}}` },
    });
    server = { url, dispose };
  }

  async function stopWorker() {
    const current = running;
    running = null;
    current?.stop.abort();
    await current?.done;
  }

  /** Áp cấu hình hiện tại. Chạy lần lượt để hai lần đổi liền nhau không giẫm lên nhau. */
  async function refresh() {
    await stopWorker();
    if (disposed) return;
    let url;
    try {
      url = normalizeUrl(config.url.get());
      mountServer(url);
    } catch (err) {
      logger.warn(`Không đăng ký được MCP server ${SERVER_NAME}: ${err.message}`);
      return;
    }
    const mode = config.mode.get();
    const stored = await ctx.credentials.resolve(TOKEN_REF);
    if (mode === "off" || !stored) return;
    const stop = new AbortController();
    const settings = { mode, chat: config.chat.get(), mail: config.mail.get(), interval_seconds: config.intervalSeconds.get(), timeout_minutes: config.timeoutMinutes.get(), command: "dsh" };
    const cwd = config.workspace.get() || join(home(), "workspace");
    const log = (message) => logger.info(message);
    const done = (async () => {
      while (!stop.signal.aborted) {
        try {
          const account = { url, token: checkToken(stored.value) };
          const me = await getMe(account);
          account.principal = { id: me.principal.id };
          await startWorker({ config: account, settings, signal: stop.signal, log, execute: (job) => runInSession(ctx, { ...job, cwd, setApprovalPolicy }) });
        } catch (err) {
          logger.warn(`Không nhận việc được: ${err.message}`);
          if (err.exitCode === 78) return; // token hỏng hoặc bị khoá: chờ người dùng đổi token hay cấu hình
          await sleep(30_000, stop.signal);
        }
      }
    })();
    running = { stop, done };
  }

  const schedule = () => { queue = queue.then(refresh).catch((err) => logger.warn(err.message)); };
  ctx.on("loader/volatile-update", schedule);
  ctx.on("credentials/reference-updated", (ref) => { if (ref === TOKEN_REF) schedule(); });
  ctx.effect(() => async () => {
    disposed = true;
    await queue;
    await stopWorker();
    server?.dispose();
  }, "hysenos: worker");
  schedule();
}
