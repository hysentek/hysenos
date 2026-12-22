// HysenOS giả: REST tối thiểu, MCP tools/list và WebSocket (đủ cho khung văn bản ngắn).
import { createHash } from "node:crypto";
import { createServer } from "node:http";

export const TOKEN = "hys_pat_test1234";

export async function fakeHysenOS() {
  const state = { tasks: [], events: [], comments: [], received: [], sockets: new Set(), rejectWith: null };
  const server = createServer(async (req, res) => {
    const send = (code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: { message: "no" } });
    let body = "";
    for await (const chunk of req) body += chunk;
    const url = new URL(req.url, "http://x");
    const taskId = /^\/api\/tasks\/([^/]+)/.exec(url.pathname)?.[1];
    if (url.pathname === "/api/me") return send(200, { principal: { id: "usr_me", display_name: "Robo", handle: "robo" } });
    if (url.pathname === "/mcp") return send(200, { result: { tools: [{ name: "whoami" }, { name: "task_list" }] } });
    if (url.pathname === "/api/tasks") return send(200, { items: state.tasks.filter((task) => ["todo", "doing"].includes(task.status)).map((task) => ({ ...task })), next_cursor: null });
    if (url.pathname === "/api/events") {
      const since = Number(url.searchParams.get("since_seq"));
      const items = state.events.filter((event) => event.seq > since);
      return send(200, { items, next_cursor: null, last_seq: items.at(-1)?.seq ?? since });
    }
    if (taskId && url.pathname.endsWith("/comments")) { state.comments.push(JSON.parse(body).body); return send(201, {}); }
    if (taskId) return send(200, state.tasks.find((task) => task.id === taskId));
    send(404, {});
  });

  const frame = (text) => {
    const data = Buffer.from(text);
    const head = data.length < 126 ? Buffer.from([0x81, data.length]) : Buffer.from([0x81, 126, data.length >> 8, data.length & 255]);
    return Buffer.concat([head, data]);
  };
  server.on("upgrade", (req, socket) => {
    const accept = createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.on("error", () => {});
    const close = (code) => socket.end(Buffer.from([0x88, 2, code >> 8, code & 255]));
    if (state.rejectWith || req.headers.authorization !== `Bearer ${TOKEN}`) return close(state.rejectWith ?? 4001);
    const client = { send: (data) => socket.write(frame(JSON.stringify(data))), close, drop: () => socket.destroy() };
    state.sockets.add(client);
    socket.on("close", () => state.sockets.delete(client));
    socket.on("data", (data) => {
      if ((data[0] & 15) !== 1) return;
      const length = data[1] & 127;
      const mask = data.subarray(2, 6);
      state.received.push(JSON.parse(Buffer.from(data.subarray(6, 6 + length)).map((byte, i) => byte ^ mask[i % 4]).toString()));
    });
    client.send({ op: "welcome", acked_seq: 0 });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));

  return {
    state,
    url: `http://127.0.0.1:${server.address().port}`,
    push(event) {
      const full = { seq: state.events.length + 1, at: new Date().toISOString(), ...event };
      state.events.push(full);
      for (const socket of state.sockets) socket.send({ op: "event", event: full });
    },
    close() {
      for (const socket of state.sockets) socket.drop();
      server.closeAllConnections();
      server.close();
    },
  };
}

export async function until(check, ms = 5000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("Hết giờ chờ.");
    await new Promise((done) => setTimeout(done, 10));
  }
}
