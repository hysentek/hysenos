// Trang cấu hình của plugin HysenOS trong mục Plugins của DeepSeek Harness (JavaScript thuần, không cần build).
window.__ModuleLoader__.load({
  id: "hysenos",
  factory(require) {
    const React = require("react");
    const h = React.createElement;
    const { useCallback, useEffect, useState } = React;
    const TOKEN_REF = "HYSENOS_TOKEN";
    const SERVER = "hysen-os";

    const TEXT = {
      en: {
        token: "Personal access token", tokenSet: "Saved. Paste a new token to replace it.", tokenUnset: "Paste the token (hys_pat_…)",
        tokenHelp: "Create it in HysenOS: profile picture, then Personal Access Token.", badToken: "A HysenOS token starts with hys_.",
        url: "HysenOS address", mode: "Work on its own", off: "Off, tools only", websocket: "Immediately (WebSocket)", polling: "On a schedule (polling)",
        interval: "Check every (seconds)", timeout: "Time limit per run (minutes)", workspace: "Working folder", workspaceHint: "Empty: ~/.hysenos/workspace",
        modeHelp: "Completes assigned tasks. Each piece of work runs in its own session and uses your model quota.",
        chat: "Reply to chat messages", chatHelp: "Direct messages, and group messages that mention this account or reply to it.",
        mail: "Handle email", mailHelp: "This account's own mailbox. Mail from outside the company only gets a draft reply, and its session has no shell or file access.", save: "Save", saving: "Saving…", saved: "Saved.", failed: "Could not save: ",
        connected: (n) => `Connected, ${n} tools available.`, waiting: "Waiting for a token.", connecting: "Connecting…", error: "Not connected. ", unauthorized: "The token is wrong, expired or revoked. Paste a new one.", missing: "Not registered. See the Harness log.",
      },
      vi: {
        token: "Personal Access Token (PAT)", tokenSet: "Đã lưu. Dán token mới để thay.", tokenUnset: "Dán token (hys_pat_…)",
        tokenHelp: "Tạo trong HysenOS: bấm ảnh đại diện, chọn Personal Access Token.", badToken: "Token HysenOS bắt đầu bằng hys_.",
        url: "Địa chỉ HysenOS", mode: "Tự làm việc", off: "Tắt, chỉ dùng tool", websocket: "Nhận ngay (WebSocket)", polling: "Kiểm tra định kỳ (polling)",
        interval: "Kiểm tra mỗi (giây)", timeout: "Giới hạn mỗi lượt (phút)", workspace: "Thư mục làm việc", workspaceHint: "Để trống: ~/.hysenos/workspace",
        modeHelp: "Tự làm task được giao. Mỗi việc chạy trong một phiên riêng và tốn hạn mức model của bạn.",
        chat: "Tự trả lời tin nhắn", chatHelp: "Tin nhắn trực tiếp, và tin trong nhóm có nhắc tên hoặc trả lời tài khoản này.",
        mail: "Tự xử lý email", mailHelp: "Hộp thư riêng của tài khoản. Thư từ ngoài công ty chỉ được soạn nháp trả lời, và phiên đọc thư đó không có shell hay file.", save: "Lưu", saving: "Đang lưu…", saved: "Đã lưu.", failed: "Không lưu được: ",
        connected: (n) => `Đã kết nối, có ${n} tool.`, waiting: "Đang chờ token.", connecting: "Đang kết nối…", error: "Chưa kết nối được. ", unauthorized: "Token sai, hết hạn hoặc đã bị thu hồi. Dán token mới.", missing: "Chưa đăng ký được. Xem nhật ký của Harness.",
      },
    };
    const t = /^vi\b/i.test(navigator.language) ? TEXT.vi : TEXT.en;

    const css = {
      form: { display: "flex", flexDirection: "column", gap: 16, maxWidth: 560 },
      label: { fontSize: 14, fontWeight: 500, lineHeight: "20px", color: "var(--dsw-alias-label-primary)" },
      hint: { fontSize: 12, lineHeight: "18px", color: "var(--dsw-alias-label-tertiary)" },
      input: { height: 34, padding: "0 12px", boxSizing: "border-box", width: "100%", border: "0.5px solid var(--dsw-alias-border-l4)", borderRadius: "var(--dsw-radius-md)", background: "var(--dsw-alias-bg-layer-3)", color: "var(--dsw-alias-label-primary)", fontSize: 14, fontFamily: "inherit" },
      button: { height: 34, padding: "0 16px", border: 0, borderRadius: "var(--dsw-radius-md)", background: "var(--dsw-alias-state-business-primary)", color: "#fff", fontSize: 14, fontWeight: 500, cursor: "pointer" },
    };

    function Field({ id, label, hint, children }) {
      return h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
        h("label", { htmlFor: id, style: css.label }, label), children, hint && h("span", { id: `${id}-hint`, style: css.hint }, hint));
    }

    function statusText(status) {
      if (!status) return t.missing;
      if (status.state === "connected") return t.connected(status.toolCount);
      if (status.state === "waiting-credentials") return t.waiting;
      if (status.state === "connecting") return t.connecting;
      if (/HTTP 401/.test(status.lastError ?? "")) return t.unauthorized;
      return t.error + (status.lastError ?? "");
    }

    const unwrap = (response) => {
      if (!response.ok) throw new Error(response.error?.message ?? "error");
      return response.value;
    };

    function createPage(ctx) {
      const { remote } = ctx;
      return function HysenosConfig({ view }) {
        const [form, setForm] = useState(null);
        const [token, setToken] = useState("");
        const [tokenSet, setTokenSet] = useState(false);
        const [status, setStatus] = useState(undefined);
        const [note, setNote] = useState("");
        const [busy, setBusy] = useState(false);

        const load = useCallback(async () => {
          const found = unwrap(await remote.settings.describe()).namespaces.find((item) => item.ns === "hysenos");
          if (found) setForm({ ...found.value });
          setTokenSet(Boolean(unwrap(await remote.credentials.describe([TOKEN_REF]))[TOKEN_REF]?.configured));
        }, []);

        useEffect(() => {
          load().catch((err) => setNote(err.message));
          const stop = new AbortController();
          (async () => {
            for await (const servers of remote.mcpManager.watch(stop.signal)) setStatus(servers.find((item) => item.name === SERVER)?.status ?? null);
          })().catch(() => {});
          return () => stop.abort();
        }, [load]);

        if (view === "summary") return null;
        if (!form) return h("p", { style: css.hint, role: "status" }, note || t.connecting);
        const set = (key) => (event) => setForm({ ...form, [key]: event.target.type === "number" ? Number(event.target.value) : event.target.value });

        const save = async (event) => {
          event.preventDefault();
          const secret = token.trim();
          if (secret && !secret.startsWith("hys_")) return setNote(t.badToken);
          setBusy(true);
          setNote(t.saving);
          try {
            // Địa chỉ trước, token sau: token mới không bị gửi tới địa chỉ cũ.
            unwrap(await remote.settings.update("hysenos", form, undefined));
            if (secret) unwrap(await remote.credentials.set(TOKEN_REF, secret));
            setToken("");
            await load();
            setNote(t.saved);
          } catch (err) {
            setNote(t.failed + err.message);
          } finally {
            setBusy(false);
          }
        };

        const check = (key) => h("div", { style: { display: "flex", flexDirection: "column", gap: 4 } },
          h("label", { style: { ...css.label, display: "flex", alignItems: "center", gap: 8 } },
            h("input", { type: "checkbox", checked: form[key] !== false, "aria-describedby": `hysenos-${key}-hint`, onChange: (event) => setForm({ ...form, [key]: event.target.checked }) }), t[key]),
          h("span", { id: `hysenos-${key}-hint`, style: css.hint }, t[`${key}Help`]));
        const input = (key, props) => h("input", { id: `hysenos-${key}`, style: css.input, value: form[key] ?? "", onChange: set(key), ...props });
        return h("form", { style: css.form, onSubmit: save },
          h("p", { role: "status", style: { ...css.label, margin: 0 } }, status === undefined ? t.connecting : statusText(status)),
          h(Field, { id: "hysenos-token", label: t.token, hint: t.tokenHelp },
            h("input", { id: "hysenos-token", type: "password", autoComplete: "off", spellCheck: false, style: css.input, value: token, placeholder: tokenSet ? t.tokenSet : t.tokenUnset, onChange: (event) => setToken(event.target.value) })),
          h(Field, { id: "hysenos-url", label: t.url }, input("url", { type: "url", required: true })),
          h(Field, { id: "hysenos-mode", label: t.mode, hint: t.modeHelp },
            h("select", { id: "hysenos-mode", style: css.input, value: form.mode, onChange: set("mode") },
              ["off", "websocket", "polling"].map((mode) => h("option", { key: mode, value: mode }, t[mode])))),
          form.mode !== "off" && check("chat"),
          form.mode !== "off" && check("mail"),
          form.mode === "polling" && h(Field, { id: "hysenos-intervalSeconds", label: t.interval }, input("intervalSeconds", { type: "number", min: 15, step: 1, required: true })),
          form.mode !== "off" && h(Field, { id: "hysenos-timeoutMinutes", label: t.timeout }, input("timeoutMinutes", { type: "number", min: 1, step: 1, required: true })),
          form.mode !== "off" && h(Field, { id: "hysenos-workspace", label: t.workspace, hint: t.workspaceHint }, input("workspace", { type: "text", spellCheck: false })),
          h("div", { style: { display: "flex", alignItems: "center", gap: 12 } },
            h("button", { type: "submit", disabled: busy, style: { ...css.button, opacity: busy ? 0.6 : 1 } }, t.save),
            h("span", { role: "status", style: css.hint }, note)));
      };
    }

    return {
      inject: ["slots", "remote", "remote.settings", "remote.credentials", "remote.mcpManager"],
      apply(ctx) {
        ctx.slots.inject("plugins.bundle.config", () => ctx.slots.register({ name: "plugins.bundle.config", key: "hysenos" }, createPage(ctx)));
      },
    };
  },
});
