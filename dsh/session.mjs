// Phần không phụ thuộc gói của DeepSeek Harness, để kiểm thử được bằng Node thường.
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { SERVER_NAME } from "../src/config.mjs";
import { sleep } from "../src/feed.mjs";

export function skillFrom(text) {
  const [, head, content] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text.replaceAll("\r\n", "\n")); // git trên Windows có thể đổi xuống dòng
  const field = (key) => new RegExp(`^${key}: (.*)$`, "m").exec(head)[1];
  return { name: field("name"), description: field("description"), content: content.trim(), source: "runtime" };
}

/** Làm một task trong một phiên DSH mới và chờ phiên đó xong. */
export async function runInSession(ctx, { task, prompt, timeoutMs, signal, cwd, setApprovalPolicy }) {
  const server = ctx.mcpManager.list().find((item) => item.name === SERVER_NAME);
  if (server?.status?.state !== "connected") return { ok: false, why: "chưa nối được tool HysenOS" };
  mkdirSync(cwd, { recursive: true });
  const { sessionId } = await ctx.sessionController.create({ cwd });
  const where = `phiên ${sessionId}`;
  let ended = null;
  const off = ctx.on("session/event", (session, event) => {
    if (session.id === sessionId && event.type === "turn/end") ended = event.data.reason;
  });
  const created = ctx.get("agents")?.get?.(sessionId);
  // Không có người ngồi duyệt: việc vượt quyền của phiên bị từ chối thay vì treo chờ bấm nút.
  if (created) setApprovalPolicy(created.session, "never");
  try {
    await ctx.sessionController.rename({ sessionId, title: `HysenOS: ${task.title}`.slice(0, 100) }).catch(() => {});
    await ctx.sessionController.prompt({ sessionId, requestId: `hysenos-${randomUUID()}`, mode: "queue", content: [{ type: "text", text: prompt }] }, signal);
    const deadline = Date.now() + timeoutMs;
    while (!signal.aborted && Date.now() < deadline) {
      const state = await ctx.sessionController.wait({ sessionId, timeoutMs: Math.min(30_000, deadline - Date.now()), maxMessages: 1 }, signal);
      if (state.reason === "idle" && ended) return ended.kind === "completed" ? { ok: true, where } : { ok: false, why: `phiên dừng (${ended.kind})`, where };
      if (state.reason !== "timeout") await sleep(1000, signal);
    }
    ctx.sessionController.cancel({ sessionId });
    return { ok: false, why: signal.aborted ? "aborted" : `quá ${Math.round(timeoutMs / 60_000)} phút`, where };
  } finally {
    off();
  }
}
