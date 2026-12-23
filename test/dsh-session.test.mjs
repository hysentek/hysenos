import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runInSession, skillFrom } from "../dsh/session.mjs";

/** DSH giả: phiên kết thúc với lý do cho trước ngay sau khi nhận prompt. */
function fakeDsh({ connected = true, reason = { kind: "completed" }, hang = false, guard = true } = {}) {
  const calls = { prompts: [], policies: [], guards: [], cancelled: 0 };
  let listener = () => {};
  const ctx = {
    mcpManager: { list: () => [{ name: "hysen-os", status: { state: connected ? "connected" : "failed" } }] },
    on: (_event, handler) => { listener = handler; return () => { listener = () => {}; }; },
    get: () => ({ get: (id) => ({ session: { id }, ctx: guard ? { tools: { guard: (check) => calls.guards.push(check) } } : {} }) }),
    sessionController: {
      create: async () => ({ sessionId: "s1" }),
      rename: async () => {},
      prompt: async (request) => {
        calls.prompts.push(request);
        listener({ id: "khac" }, { type: "turn/end", data: { reason: { kind: "error" } } });
        if (!hang) listener({ id: "s1" }, { type: "turn/end", data: { reason } });
      },
      wait: async () => { await new Promise((done) => setTimeout(done, 5)); return { reason: hang ? "timeout" : "idle" }; },
      cancel: () => { calls.cancelled++; },
    },
  };
  const run = (extra = {}) => runInSession(ctx, {
    title: "Việc", prompt: "làm đi", timeoutMs: 5000, signal: new AbortController().signal, cwd: mkdtempSync(join(tmpdir(), "hysenos-")),
    setApprovalPolicy: (session, policy) => calls.policies.push([session.id, policy]), ...extra,
  });
  return { calls, run };
}

test("plugin DSH: chạy task trong một phiên không hỏi duyệt, chờ đúng phiên đó xong", async () => {
  const { calls, run } = fakeDsh();
  assert.equal((await run()).ok, true);
  assert.equal(calls.prompts[0].content[0].text, "làm đi");
  assert.deepEqual(calls.policies, [["s1", "never"]]);
});

test("plugin DSH: chưa nối được tool thì không mở phiên", async () => {
  const { calls, run } = fakeDsh({ connected: false });
  assert.match((await run({ connectMs: 0 })).why, /chưa nối được/);
  assert.equal(calls.prompts.length, 0);
});

test("plugin DSH: phiên lỗi hoặc quá giờ thì báo thất bại", async () => {
  assert.match((await fakeDsh({ reason: { kind: "error" } }).run()).why, /phiên dừng \(error\)/);
  const slow = fakeDsh({ hang: true });
  assert.match((await slow.run({ timeoutMs: 20 })).why, /quá/);
  assert.equal(slow.calls.cancelled, 1);
});

test("plugin DSH: thư từ ngoài công ty thì phiên chỉ dùng được tool đã liệt kê; không gắn được rào thì không chạy", async () => {
  const { calls, run } = fakeDsh();
  assert.equal((await run({ tools: ["mail_draft"] })).ok, true);
  const [check] = calls.guards;
  assert.equal(check({ name: "mcp__hysen-os__mail_draft" }), undefined);
  for (const name of ["bash", "read", "run_code", "web_fetch", "mail_draft", "mcp__hysen-os__mail_send", "mcp__hysen-os__task_create"]) assert.ok(check({ name }), name);
  const open = fakeDsh({ guard: false });
  assert.equal((await open.run({ tools: ["mail_draft"] })).skip, true);
  assert.equal(open.calls.prompts.length, 0);
  assert.equal((await open.run()).ok, true);
});

test("plugin DSH: đọc được skill đi kèm", () => {
  const skill = skillFrom(readFileSync(new URL("../skills/hysenos/SKILL.md", import.meta.url), "utf8"));
  assert.equal(skill.name, "hysenos");
  assert.ok(skill.description.length > 50);
  assert.match(skill.content, /^# /);
});
