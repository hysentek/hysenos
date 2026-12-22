// Hai cách biết có việc mới: giữ WebSocket (đẩy ngay) hoặc hỏi định kỳ. Cùng trả về một dạng sự kiện.
import { getEvents } from "./api.mjs";

const FATAL = {
  4001: "Token sai, hết hạn hoặc đã bị thu hồi.",
  4003: "Tài khoản đang bị tạm dừng hoặc khoá.",
  4009: "Token này đang được một bộ nghe khác dùng (mỗi token chỉ giữ một kết nối).",
};

/**
 * Giữ WebSocket tới khi signal huỷ. onReady chạy sau mỗi lần kết nối (để đối chiếu việc bị lỡ).
 * Ném lỗi khi server từ chối hẳn (token hỏng, bị khoá, bị thay).
 */
export function websocketFeed({ config, cursor, onEvent, onReady, onDown = () => {}, signal }) {
  return new Promise((resolve, reject) => {
    let attempt = 0;
    let socket;
    let retry;
    const stop = () => {
      clearTimeout(retry);
      socket?.close();
      resolve();
    };
    if (signal.aborted) return resolve();
    signal.addEventListener("abort", stop, { once: true });

    const connect = () => {
      socket = new WebSocket(`${config.url.replace(/^http/, "ws")}/ws`, { headers: { authorization: `Bearer ${config.token}` } });
      const current = socket;
      let ping;
      let lastFrame = Date.now();
      let done = false;
      const down = (code) => {
        if (done) return;
        done = true;
        clearInterval(ping);
        if (signal.aborted) return;
        if (FATAL[code]) {
          signal.removeEventListener("abort", stop);
          return reject(Object.assign(new Error(FATAL[code]), { exitCode: 78 }));
        }
        const seconds = Math.min(30, 2 ** attempt++) * (0.8 + Math.random() * 0.4);
        onDown(code, seconds);
        retry = setTimeout(connect, seconds * 1000);
      };
      ping = setInterval(() => {
        // Mạng rớt không báo: quá 70 giây không có khung nào thì tự nối lại.
        if (Date.now() - lastFrame > 70_000) {
          current.close();
          return down(1006);
        }
        if (current.readyState === WebSocket.OPEN) current.send('{"op":"ping"}');
      }, 25_000);
      current.onmessage = (frame) => {
        if (done) return;
        lastFrame = Date.now();
        let message;
        try { message = JSON.parse(String(frame.data)); } catch { return; }
        if (message.op === "welcome") {
          attempt = 0;
          if (cursor.get() !== null) current.send(JSON.stringify({ op: "resume", last_seq: cursor.get() }));
          onReady(message);
        } else if (message.op === "event") {
          onEvent(message.event);
          if (message.event.seq > (cursor.get() ?? -1)) cursor.set(message.event.seq);
        } else if (message.op === "resync_required") {
          cursor.set(message.from_seq);
          onReady(message);
        }
      };
      current.onclose = (event) => down(event.code);
      current.onerror = () => {}; // onclose luôn theo sau
    };
    connect();
  });
}

/** Đọc một lượt các sự kiện mới. Lần đầu chỉ ghi mốc, không phát lại lịch sử cũ. */
export async function pollEvents({ config, cursor, onEvent }) {
  const first = cursor.get() === null;
  let since = cursor.get() ?? 0;
  for (;;) {
    const page = await getEvents(config, since);
    if (!first) for (const event of page.items) onEvent(event);
    const next = Math.max(since, page.last_seq ?? 0, ...page.items.map((event) => event.seq));
    cursor.set(next);
    if (page.items.length === 0 || next === since) return;
    since = next;
  }
}

export const sleep = (ms, signal) =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
