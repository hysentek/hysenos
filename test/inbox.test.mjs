import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { findHarness } from "../src/harness/index.mjs";
import { BOT_REPLY_LIMIT, EXTERNAL_MAIL_TOOLS } from "../src/inbox.mjs";
import { createWorker, loadState, startWorker } from "../src/worker.mjs";
import { fakeHysenOS, ME, TOKEN, until } from "./fake-server.mjs";

const LAN = { id: "usr_lan", type: "user", handle: "lan", display_name: "Lan" };
const BOT = { id: "usr_bot", type: "user", handle: "bot", display_name: "Bot", digital_worker: true };

let server;
let config;
let stop;
let runs;
beforeEach(async () => {
  process.env.HYSENOS_HOME = mkdtempSync(join(tmpdir(), "hysenos-"));
  server = await fakeHysenOS();
  config = { url: server.url, token: TOKEN, principal: { id: "usr_me" } };
  stop = new AbortController();
  runs = [];
});
afterEach(() => {
  stop.abort();
  server.close();
});

const settings = { command: "x", settle_ms: 0 };
const channel = (id, type = "dm") => { server.state.channels.push({ id, type, name: id }); server.state.messages[id] = []; };
/** Worker đã qua lần đầu (đã ghi mốc). act: việc harness giả làm trong lượt chạy. */
async function ready(act = () => {}, extra = {}) {
  const state = loadState();
  const worker = createWorker({ config, settings: { ...settings, ...extra }, state, signal: stop.signal, log: () => {}, execute: async (job) => { runs.push(job); return (await act(job)) ?? { ok: true }; } });
  await worker.syncChat();
  await worker.sync();
  return { state, worker };
}
const reply = (job) => { server.say(job.id, ME, "đây ạ"); };

test("chat: bỏ qua tin cũ khi mới bật, tin mới trong DM được trả lời một lần, cả sau khi khởi động lại", async () => {
  channel("dm1");
  server.say("dm1", LAN, "tin cũ");
  const { worker } = await ready(reply);
  assert.equal(runs.length, 0);
  server.say("dm1", LAN, "chào em");
  server.say("dm1", LAN, "báo cáo đâu?");
  await worker.syncChat();
  await worker.syncChat();
  assert.equal(runs.length, 1);
  assert.match(runs[0].prompt, /msg_dm1_3/);
  assert.match(runs[0].prompt, /Phải trả lời/);
  assert.deepEqual(server.state.reads, [["dm1", 3]]);
  await ready(reply);
  assert.equal(runs.length, 1);
});

test("chat: DM của người chưa quen (kênh mới) vẫn được trả lời", async () => {
  const { worker } = await ready(reply);
  channel("dm2");
  server.say("dm2", LAN, "xin chào");
  await worker.syncChat();
  assert.equal(runs.length, 1);
});

test("chat nhóm: chỉ khi được nhắc tên hoặc được trả lời; @all thì không bắt buộc trả lời", async () => {
  channel("g", "group");
  const { worker } = await ready(reply);
  server.say("g", LAN, "mọi người ơi");
  await worker.syncChat();
  assert.equal(runs.length, 0);
  server.say("g", LAN, "@robo xem giúp", { mentions: ["usr_me"] });
  await worker.syncChat();
  assert.equal(runs.length, 1);
  server.say("g", LAN, "cảm ơn, còn gì nữa?", { reply_to_id: server.state.messages.g.at(-1).id });
  await worker.syncChat();
  assert.equal(runs.length, 2);
  server.say("g", LAN, "@all họp 3 giờ", { mentions: ["usr_me"] });
  await worker.syncChat();
  assert.match(runs[2].prompt, /Chỉ trả lời khi nội dung cần/);
});

test("chat: tin đến trong lúc đang trả lời được xử lý ở lượt sau", async () => {
  channel("dm1");
  let first = true;
  const { worker } = await ready((job) => {
    if (first) { first = false; server.say("dm1", LAN, "à thêm nữa"); }
    reply(job);
  });
  server.say("dm1", LAN, "một");
  await worker.syncChat();
  await worker.syncChat();
  assert.equal(runs.length, 2);
});

test("chat: hai nhân sự số nhắn nhau thì dừng sau số tin giới hạn, có người vào thì chạy lại", async () => {
  channel("dm1");
  const { worker } = await ready(reply);
  for (let i = 0; i < BOT_REPLY_LIMIT + 5; i++) {
    server.say("dm1", BOT, "vâng");
    await worker.syncChat();
  }
  assert.equal(runs.length, BOT_REPLY_LIMIT);
  assert.match(runs[0].prompt, /không nhắn lại để cảm ơn/);
  server.say("dm1", LAN, "hai bạn làm đến đâu rồi?");
  await worker.syncChat();
  assert.equal(runs.length, BOT_REPLY_LIMIT + 1);
});

test("chat: chạy xong mà quên trả lời thì thử lại, hết lượt thì báo người gửi một lần; thả cảm xúc cũng tính", async () => {
  channel("dm1");
  const { worker, state } = await ready();
  server.say("dm1", LAN, "alo");
  for (let i = 0; i < 5; i++) {
    await worker.syncChat();
    if (state.chats.dm1.retry_at) state.chats.dm1.retry_at = 1;
  }
  assert.equal(runs.length, 3);
  assert.match(runs[1].prompt, /chưa gửi câu trả lời/);
  assert.match(server.state.messages.dm1.at(-1).body, /chưa xử lý được/);
  assert.equal(server.state.messages.dm1.length, 2);
  const again = await ready(() => { server.state.messages.dm1.at(-1).reactions = { "👍": ["usr_me"] }; });
  server.say("dm1", LAN, "cảm ơn");
  await again.worker.syncChat();
  assert.equal(runs.length, 4);
  assert.equal(again.state.chats.dm1.retry_at, undefined);
});

test("bị dừng giữa chừng thì làm tiếp sau khi khởi động lại, không tính là lỗi", async () => {
  channel("dm1");
  const { worker } = await ready(() => { stop.abort(); return { ok: false, why: "aborted" }; });
  server.say("dm1", LAN, "alo");
  await worker.syncChat();
  stop = new AbortController();
  const { state } = await ready(reply);
  assert.equal(runs.length, 2);
  assert.equal(state.chats.dm1.attempts, undefined);
});

const mail = (id, direction, extra = {}) => {
  const at = new Date(Date.now() + server.state.mails.length).toISOString();
  const thread = { id, subject: `Thư ${id}`, unread: true, last_message_at: at, messages: [{ id: `eml_${id}`, direction, status: "received", from: { address: "a@b.c" }, created_at: at }], ...extra };
  server.state.mails.push(thread);
  return thread;
};

test("email: bỏ qua thư cũ, chỉ xử lý hộp thư riêng; thư ngoài công ty chỉ có tool giới hạn", async () => {
  mail("cu", "internal");
  const { worker, state } = await ready();
  await new Promise((done) => setTimeout(done, 5));
  mail("trong", "internal");
  mail("ngoai", "inbound");
  await worker.sync();
  await worker.sync();
  assert.deepEqual(runs.map((job) => job.id).sort(), ["ngoai", "trong"]);
  const [inside, outside] = ["trong", "ngoai"].map((id) => runs.find((job) => job.id === id));
  assert.equal(inside.tools, undefined);
  assert.deepEqual(outside.tools, EXTERNAL_MAIL_TOOLS);
  for (const name of ["mail_send", "task_create"]) assert.ok(!EXTERNAL_MAIL_TOOLS.includes(name));
  assert.deepEqual(state.mails, {});
  assert.deepEqual(server.state.mails.map((thread) => thread.unread), [true, false, false]);
});

test("email: đã gửi nhiều thư trong luồng thì dừng; không chạy được thì trả về chưa đọc và không thử mãi", async () => {
  const { worker } = await ready(() => ({ ok: false, skip: true, why: "x" }));
  const loop = mail("lap", "internal");
  for (let i = 0; i < 4; i++) loop.messages.unshift({ id: `s${i}`, direction: "internal", status: "sent", sent_by: ME, created_at: new Date().toISOString() });
  await worker.sync();
  assert.equal(runs.length, 0);
  loop.unread = false;
  const bad = mail("hong", "inbound");
  await worker.sync();
  await worker.sync();
  assert.equal(runs.length, 1);
  assert.equal(bad.unread, true);
});

test("tắt chat, mail; thiếu quyền chat hoặc mail thì task vẫn chạy", async () => {
  channel("dm1");
  const off = await ready(reply, { chat: false, mail: false });
  server.say("dm1", LAN, "alo");
  mail("m", "internal");
  await off.worker.syncChat();
  await off.worker.sync();
  assert.equal(runs.length, 0);
  server.state.deny = new Set(["chat", "mail"]);
  server.state.tasks = [{ id: "tsk_1", title: "Việc", status: "todo", updated_at: "t1" }];
  await ready(reply);
  assert.deepEqual(runs.map((job) => job.id), ["tsk_1"]);
});

test("WebSocket: chat được trả lời ngay cả khi task đang chạy; chat xong thì xem lại task", async () => {
  channel("dm1");
  let release;
  const held = new Promise((done) => { release = done; });
  server.state.tasks = [{ id: "tsk_1", title: "Việc dài", status: "todo", updated_at: "t1" }];
  const done = startWorker({ config, settings: { ...settings, mode: "websocket" }, signal: stop.signal, log: () => {}, execute: async (job) => {
    runs.push(job.id);
    if (job.id === "tsk_1") await held;
    if (job.id === "dm1") { server.state.tasks.push({ id: "tsk_2", title: "Tự giao", status: "todo", updated_at: "t1" }); reply(job); }
    return { ok: true };
  } });
  await until(() => runs.includes("tsk_1") && loadState().chat_ready);
  server.say("dm1", LAN, "alo");
  await until(() => runs.includes("dm1"));
  assert.ok(!runs.includes("tsk_2"));
  release();
  await until(() => runs.includes("tsk_2"));
  stop.abort();
  await done;
});

test("harness: Claude Code giới hạn được tool, DSH headless thì không", () => {
  const [, args] = findHarness("claude-code").worker.limited({ allow: ["Bash"], args: ["--x"] }, ["mail_draft"]);
  assert.equal(args[args.indexOf("--allowedTools") + 1], "mcp__hysen-os__mail_draft");
  assert.ok(!args.includes("--x"));
  assert.equal(findHarness("deepseek-harness").worker.limited, undefined);
});
