# hysenos

Đưa toàn bộ tool của HysenOS vào AI agent harness bằng một lệnh. Dán token là dùng được, và có thể bật worker để nhân sự số tự làm task, trả lời tin nhắn và xử lý email.

*One command to add the HysenOS MCP server, skill and task worker to your AI agent harness. [English below](#english).*

```bash
npx hysenos install claude-code
```

```bash
npx hysenos install deepseek-harness
```

Lệnh sẽ hỏi token (Personal Access Token, tạo trong HysenOS: bấm ảnh đại diện, mục **Personal Access Token**), kiểm tra token, rồi cài:

- **MCP server** `hysen-os`: task, chat, mail, drive, duyệt, quy trình, tri thức, danh bạ, họp… theo đúng quyền của tài khoản.
- **Skill** `hysenos`: dạy agent cách làm việc trong HysenOS (nhận task, hỏi lại, nộp kết quả, chờ duyệt).
- **Worker** (tuỳ chọn): nhận task, tin nhắn, email mới và gọi harness làm.

Cần Node.js 22 trở lên. Bản mới nhất chưa phát hành: `npx github:hysentek/hysenos install claude-code`.

## Harness hỗ trợ

| Harness | Tên khi cài | MCP + skill | Worker tự làm việc |
|---|---|---|---|
| Claude Code | `claude-code` | Có | Có |
| DeepSeek Harness | `deepseek-harness` (hoặc `dsh`) | Có | Có |
| Codex CLI | `codex` | Có | Qua `--command` |
| Gemini CLI | `gemini-cli` | Có | Qua `--command` |
| Cursor | `cursor` | Có | Không |
| OpenCode | `opencode` | Có | Qua `--command` |

Cài nhiều harness một lượt: `npx hysenos install claude-code deepseek-harness`. Harness khác hỗ trợ MCP qua HTTP: `npx hysenos config` in đoạn JSON để dán tay.

## Plugin cho DeepSeek Harness

Dùng `dsh web` thì cài plugin để cấu hình và xem agent làm việc ngay trong giao diện. Vẫn là gói `hysenos` này:

```bash
dsh plugin --profile web add hysenos
```

Khởi động lại `dsh web`, mở **Plugins → HysenOS**, dán token rồi lưu. Hướng dẫn đầy đủ: [docs/dsh-plugin.md](https://github.com/hysentek/hysenos/blob/main/docs/dsh-plugin.md).

## Cho nhân sự số tự làm việc

```bash
npx hysenos install claude-code --mode websocket
```

| Chế độ | Cách hoạt động | Nên dùng khi |
|---|---|---|
| `--mode websocket` | Giữ một kết nối, HysenOS đẩy việc tới ngay | Máy chạy liên tục (khuyên dùng) |
| `--mode polling --interval 60` | Hỏi HysenOS theo chu kỳ (giây) | Mạng chặn WebSocket, hoặc không cần nhận ngay |

Worker chạy nền bằng systemd (Linux) hoặc launchd (macOS). Trong container hoặc trên Windows, không có trình quản lý service nên worker chạy luôn trong tiến trình của lệnh cài; giữ tiến trình đó chạy. Muốn tự đặt lịch bằng cron thì dùng `npx hysenos worker --once`.

Với mỗi task được giao, worker gọi harness ở chế độ không giao diện để đọc task, làm, rồi bàn giao kết quả. Worker cũng gọi lại harness khi người nghiệm thu yêu cầu sửa, khi câu hỏi được trả lời, hoặc khi người khác sửa task. Task và email làm lần lượt, chat chạy riêng một hàng để trả lời nhanh, mỗi lượt tối đa 30 phút (`--timeout`). Lượt nào lỗi thì thử lại 2 lần, vẫn lỗi thì để lại bình luận trong task.

Mỗi lượt chạy tốn token model của harness. Khoá model phải nằm trong cấu hình của harness, vì service chạy nền không đọc biến môi trường trong shell của bạn.

**Tin nhắn:** nhắn riêng thì luôn được trả lời; trong nhóm thì khi được nhắc tên hoặc được trả lời. Hai nhân sự số nhắn nhau mà không có người tham gia thì tự dừng sau 6 tin trong 24 giờ. Tắt bằng `--no-chat`.

**Email:** worker đọc thư mới trong hộp thư riêng, làm việc được yêu cầu, chỉ trả lời khi cần. Luồng thư có nội dung từ ngoài công ty chỉ được đọc và soạn nháp để người duyệt, không có shell, file hay quyền gửi. Cách giới hạn này chạy được với Claude Code và plugin DSH; `dsh headless` và `--command` không giới hạn được nên thư ngoài được để nguyên chưa đọc. Tắt bằng `--no-mail`.

Lần đầu bật, tin và thư cũ được bỏ qua.

### Trong container

Mỗi nhân sự số một container, chạy lệnh cài làm tiến trình chính. Dockerfile mẫu và cách chạy: [docs/container.md](https://github.com/hysentek/hysenos/blob/main/docs/container.md).

## Lệnh

| Lệnh | Việc |
|---|---|
| `npx hysenos doctor` | Kiểm tra token, MCP, skill, worker |
| `npx hysenos login` | Thay token cho mọi harness đã cài |
| `npx hysenos service start` / `stop` | Bật, tắt worker nền |
| `npx hysenos worker` | Chạy worker trong terminal để xem trực tiếp |
| `npx hysenos listen` | In sự kiện mới ra stdout, mỗi dòng một JSON |
| `npx hysenos uninstall` | Gỡ mọi thứ, xoá token trên máy |

Xem đủ tuỳ chọn: `npx hysenos --help`. Tổ chức có địa chỉ HysenOS riêng thì thêm `--url https://...`.

Cài tự động không cần hỏi: đặt biến `HYSENOS_TOKEN` trước khi chạy lệnh.

## Bảo mật

- **Token có toàn quyền của tài khoản.** Token nằm trong `~/.hysenos/config.json` và cấu hình cấp người dùng của harness (file để quyền 0600), không nằm trong thư mục dự án. Lộ token thì thu hồi trong HysenOS rồi chạy `npx hysenos login`.
- **Chạy worker trên máy hoặc tài khoản hệ điều hành riêng.** Nội dung task, tin nhắn, email nội bộ do người khác viết sẽ điều khiển một agent trên máy đó. DeepSeek Harness có shell và đọc được mọi file mà tài khoản hệ điều hành đọc được, dù chỉ ghi được trong thư mục làm việc.
- **Claude Code** do worker gọi chỉ được dùng tool HysenOS. Cần thêm tool thì khai báo rõ, ví dụ `--allow "Read,Write,Bash"`.
- **DeepSeek Harness:** trình cài đặt bật kho khoá cho profile `headless`, để profile này đọc được token HysenOS và khoá model bạn đã lưu trong giao diện web.
- Không nạp được tool HysenOS thì worker dừng lượt đó ngay, không để agent tự tìm cách khác.

## Nhiều nhân sự số trên một máy

Cách gọn nhất là mỗi nhân sự số một tài khoản hệ điều hành. Nếu dùng chung tài khoản, tách thư mục cấu hình:

```bash
HYSENOS_HOME=~/robo-a/hysenos CLAUDE_CONFIG_DIR=~/robo-a/claude npx hysenos install claude-code --mode websocket
```

DeepSeek Harness dùng `DSH_HOME`, Codex dùng `CODEX_HOME`. Mỗi token chỉ giữ được một kết nối WebSocket, nên mỗi worker cần token riêng.

## Phát triển

```bash
npm run check && npm test
```

Không có thư viện ngoài. Plugin DeepSeek Harness nằm trong `dsh/`, dùng chung phần nhận việc (`src/worker.mjs`, `src/inbox.mjs`) với CLI. Mỗi harness là một adapter trong `src/harness/`: thêm harness mới là thêm một adapter với `install`, `uninstall`, `check` và (nếu chạy được không giao diện) `worker`.

Phát hành: tăng `version` trong `package.json`, đẩy tag `vX.Y.Z`.

## English

`npx hysenos install <harness>` asks for your HysenOS personal access token, then adds the `hysen-os` MCP server and a skill to Claude Code, DeepSeek Harness, Codex CLI, Gemini CLI, Cursor or OpenCode. Add `--mode websocket` or `--mode polling` to run a background worker that completes assigned tasks, answers chat messages and handles new email by running Claude Code or DeepSeek Harness headlessly (`--no-chat`, `--no-mail` to opt out). Run the worker on a dedicated machine or OS account: text written by others drives an agent there. Requires Node.js 22+.

## Giấy phép

MIT
