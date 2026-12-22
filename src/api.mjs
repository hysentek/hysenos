// REST và MCP của HysenOS mà CLI cần dùng.

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    if (status === 401 || status === 403) this.exitCode = 78;
  }
}

const MESSAGES = {
  401: "Token sai, hết hạn hoặc đã bị thu hồi. Tạo token mới trong HysenOS rồi chạy lại.",
  403: "Tài khoản không được phép (có thể đang bị khoá, tạm dừng hoặc phải đổi mật khẩu trước).",
  429: "HysenOS đang giới hạn tần suất, thử lại sau.",
};

async function request(config, path, init = {}) {
  let response;
  try {
    response = await fetch(`${config.url}${path}`, {
      ...init,
      redirect: "error", // không gửi token theo chuyển hướng
      signal: AbortSignal.timeout(30_000),
      headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json", ...init.headers },
    });
  } catch (err) {
    throw new ApiError(0, `Không kết nối được ${config.url} (${err.cause?.code ?? err.name}).`);
  }
  const text = await response.text();
  if (!response.ok) {
    let detail = "";
    try { detail = JSON.parse(text).error?.message ?? ""; } catch { /* không phải JSON */ }
    throw new ApiError(response.status, MESSAGES[response.status] ?? `HysenOS trả lỗi ${response.status}. ${detail}`.trim());
  }
  return text;
}

const getJson = async (config, path) => JSON.parse(await request(config, path));

export const getMe = (config) => getJson(config, "/api/me");
export const getTask = (config, id) => getJson(config, `/api/tasks/${encodeURIComponent(id)}`);
export const getEvents = (config, since) => getJson(config, `/api/events?since_seq=${since}&limit=200`);

export async function listOpenTasks(config) {
  const items = [];
  let cursor = null;
  do {
    const page = await getJson(config, `/api/tasks?view=assigned&status=todo,doing&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return items;
}

export const commentTask = (config, id, body) =>
  request(config, `/api/tasks/${encodeURIComponent(id)}/comments`, { method: "POST", body: JSON.stringify({ body }) });

/** Gọi MCP tools/list, trả tên tool mà token này được dùng. */
export async function listTools(config, mcpPath) {
  const text = await request(config, mcpPath, {
    method: "POST",
    headers: { accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const data = text.split("\n").find((line) => line.startsWith("data:"));
  const message = JSON.parse(data ? data.slice(5) : text);
  if (message.error) throw new Error(`MCP báo lỗi: ${message.error.message}`);
  return message.result.tools.map((tool) => tool.name);
}
