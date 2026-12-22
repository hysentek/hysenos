import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { pollEvents, websocketFeed } from "../src/feed.mjs";
import { createWorker, decide, loadState, lock, runHarness, wakeReason } from "../src/worker.mjs";
import { fakeHysenOS, TOKEN, until } from "./fake-server.mjs";

let server;
let config;
let stop;
beforeEach(async () => {
  process.env.HYSENOS_HOME = mkdtempSync(join(tmpdir(), "hysenos-"));
  server = await fakeHysenOS();
  config = { url: server.url, token: TOKEN, principal: { id: "usr_me" } };
  stop = new AbortController();
});
afterEach(() => {
  stop.abort();
  server.close();
});

const task = (extra = {}) => ({ id: "tsk_1", title: "Việc", status: "todo", updated_at: "t1", ...extra });
const settings = { command: "x" };

function workerWith(execute, state = loadState()) {
  return { state, worker: createWorker({ config, settings, state, signal: stop.signal, execute }) };
}

test("decide: chỉ gọi harness khi có việc thật", () => {
  assert.equal(decide(task(), undefined), "task mới được giao");
  assert.equal(decide(task({ status: "doing" }), undefined), null, "task đang làm dở từ trước khi cài worker");
  assert.equal(decide(task(), { updated_at: "t1" }), null);
  assert.ok(decide(task({ updated_at: "t2" }), { updated_at: "t1" }));
  assert.ok(decide(task(), { running: true, updated_at: "t1" }), "bị ngắt giữa chừng");
  assert.equal(decide(task(), { retry_at: 10, updated_at: "t1" }, undefined, 5), null);
  assert.ok(decide(task(), { retry_at: 10, updated_at: "t1" }, undefined, 10));
  assert.equal(decide(task(), { gave_up: true, updated_at: "t1" }), null);
  assert.ok(decide(task({ updated_at: "t2" }), { gave_up: true, updated_at: "t1" }));
});

test("wakeReason: được trả lời, bị yêu cầu sửa, bị sửa trong lúc chạy", () => {
  assert.equal(wakeReason({ type: "input_request.answered", payload: { input_request: { task_id: "tsk_1" } } }).id, "tsk_1");
  assert.equal(wakeReason({ type: "task.reviewed", payload: { decision: "changes_requested", task: { id: "tsk_1" } } }).id, "tsk_1");
  assert.equal(wakeReason({ type: "task.reviewed", payload: { decision: "accepted", task: { id: "tsk_1" } } }), null);
  const context = { records: { tsk_1: { started_at: "2026-01-01T00:00:01Z" } }, selfId: "usr_me" };
  const updated = (actor_id, at) => ({ type: "task.updated", actor_id, at, payload: { task: { id: "tsk_1" } } });
  assert.ok(wakeReason(updated("usr_other", "2026-01-01T00:00:02Z"), context));
  assert.equal(wakeReason(updated("usr_other", "2026-01-01T00:00:00Z"), context), null);
  assert.equal(wakeReason(updated("usr_me", "2026-01-01T00:00:02Z"), context), null);
});

test("chạy một lần cho mỗi task; thay đổi do chính lượt chạy không gọi lại", async () => {
  server.state.tasks = [task()];
  const prompts = [];
  const { worker } = workerWith(async ({ prompt }) => {
    prompts.push(prompt);
    Object.assign(server.state.tasks[0], { status: "doing", updated_at: "t2" });
    return { ok: true };
  });
  await worker.sync();
  await worker.sync();
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /tsk_1/);
  assert.doesNotMatch(prompts[0], new RegExp(TOKEN));
  worker.onEvent({ type: "input_request.answered", payload: { input_request: { task_id: "tsk_1" } } });
  await worker.sync();
  assert.equal(prompts.length, 2);
});

test("lỗi ba lần thì dừng và báo vào task một lần", async () => {
  server.state.tasks = [task()];
  let runs = 0;
  const { worker, state } = workerWith(async () => { runs++; return { ok: false, why: "hỏng" }; });
  for (let i = 0; i < 5; i++) {
    await worker.sync();
    if (state.tasks.tsk_1.retry_at) state.tasks.tsk_1.retry_at = 1; // đã tới giờ thử lại
  }
  assert.equal(runs, 3);
  assert.equal(server.state.comments.length, 1);
});

test("polling: lần đầu không phát lại lịch sử, sau đó nhận sự kiện mới", async () => {
  server.push({ type: "task.assigned", payload: {} });
  let last = null;
  const seen = [];
  const options = { config, cursor: { get: () => last, set: (seq) => { last = seq; } }, onEvent: (event) => seen.push(event.type) };
  await pollEvents(options);
  assert.deepEqual(seen, []);
  server.push({ type: "task.updated", payload: {} });
  await pollEvents(options);
  assert.deepEqual(seen, ["task.updated"]);
});

test("WebSocket: nhận sự kiện, rớt thì nối lại và resume từ vị trí cũ", async () => {
  let last = null;
  const seen = [];
  let ready = 0;
  const feed = websocketFeed({
    config, signal: stop.signal, cursor: { get: () => last, set: (seq) => { last = seq; } },
    onEvent: (event) => seen.push(event.seq), onReady: () => { ready++; },
  });
  await until(() => ready === 1);
  server.push({ type: "task.assigned", payload: {} });
  await until(() => seen.length === 1);
  for (const socket of server.state.sockets) socket.drop();
  await until(() => ready === 2);
  await until(() => server.state.received.some((frame) => frame.op === "resume" && frame.last_seq === 1));
  stop.abort();
  await feed;
});

test("WebSocket: token bị từ chối thì báo lỗi, không nối lại mãi", async () => {
  server.state.rejectWith = 4001;
  await assert.rejects(websocketFeed({ config, signal: stop.signal, cursor: { get: () => null, set() {} }, onEvent() {}, onReady() {} }),
    (err) => err.exitCode === 78 && /Token/.test(err.message));
});

const harness = (code, extra = {}) => runHarness([process.execPath, ["-e", code]], {
  prompt: "xin chào", cwd: process.env.HYSENOS_HOME, logFile: join(process.env.HYSENOS_HOME, "run.log"), timeoutMs: 20_000, signal: stop.signal, ...extra,
});

test("runHarness: prompt qua stdin, mã thoát, thiếu tool, hết giờ, thiếu lệnh", { skip: process.platform === "win32" }, async () => {
  const read = 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.exit(s==="xin chào"?0:3))';
  assert.deepEqual(await harness(read), { ok: true, why: null });
  assert.equal((await harness("process.exit(4)")).why, "mã thoát 4");
  assert.match((await harness("setTimeout(()=>{},60000)", { timeoutMs: 200 })).why, /quá/);
  assert.match((await harness('console.error("hysenos-mcp (x): Error");setTimeout(()=>{},60000)', { fatal: /^hysenos-mcp \(/m })).why, /không nạp được tool/);
  const missing = await runHarness(["khong-co-lenh-nay", []], { prompt: "", cwd: process.env.HYSENOS_HOME, logFile: join(process.env.HYSENOS_HOME, "x.log"), timeoutMs: 1000, signal: stop.signal });
  assert.match(missing.why, /không tìm thấy lệnh/);
});

test("khoá: chặn worker thứ hai, tự bỏ khoá cũ của tiến trình đã chết", () => {
  const path = join(process.env.HYSENOS_HOME, "worker.lock");
  writeFileSync(path, String(process.ppid));
  assert.throws(lock, /Worker khác đang chạy/);
  if (process.platform === "linux") {
    writeFileSync(path, `${process.ppid} 1`); // PID còn sống nhưng là tiến trình khác, như sau khi container khởi động lại
    lock()();
  }
  writeFileSync(path, "99999999");
  lock()();
  assert.equal(existsSync(path), false);
});
