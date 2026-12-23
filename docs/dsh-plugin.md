# Plugin HysenOS cho DeepSeek Harness

Plugin đưa HysenOS vào giao diện web của DeepSeek Harness (DSH): dán token một lần, dùng được mọi tool, và có thể để DSH tự làm task, trả lời tin nhắn, xử lý email của tài khoản đó. Mỗi việc chạy trong một phiên riêng, mở ra xem được từng bước.

*English summary at the [end](#english).*

## Cần có

- DeepSeek Harness 0.2.2 trở lên, dùng qua `dsh web` (đã thử với 0.2.2-rc.5 và 0.3.0-rc.4), và một model đã cấu hình.
- Node.js 22 trở lên và pnpm. DSH dùng pnpm để cài plugin; chưa có thì chạy `npm install -g pnpm`.
- Token HysenOS (Personal Access Token). Tạo trong HysenOS: bấm ảnh đại diện, chọn **Personal Access Token**. Nhân sự số dùng token của chính tài khoản nhân sự số, không dùng token của người thật.

## Cài đặt

Cách 1, trong giao diện DSH: mở **Plugins**, chọn thêm plugin, nhập `hysenos`, rồi bật plugin sau khi cài xong.

Cách 2, bằng lệnh:

```bash
dsh plugin --profile web add hysenos
```

Cài bằng lệnh thì khởi động lại `dsh web` để nạp plugin.

## Cấu hình

Mở **Plugins**, chọn **HysenOS**, điền rồi bấm **Lưu**. Biểu mẫu hiện tiếng Việt khi trình duyệt đặt tiếng Việt.

| Mục | Ý nghĩa |
|---|---|
| Personal Access Token | Lưu trong kho khoá của DSH, không nằm trong file cấu hình và không hiện lại |
| Địa chỉ HysenOS | Mặc định `https://os.hysensi.com`. Tổ chức có địa chỉ riêng thì sửa ở đây |
| Tự làm việc | **Tắt**: chỉ dùng tool. **Nhận ngay (WebSocket)**: HysenOS đẩy việc tới, nên dùng khi máy chạy liên tục. **Kiểm tra định kỳ (polling)**: hỏi theo chu kỳ, dùng khi mạng chặn WebSocket |
| Tự trả lời tin nhắn | Bật sẵn. Tắt thì plugin không động tới chat |
| Tự xử lý email | Bật sẵn. Tắt thì plugin không động tới hộp thư |
| Kiểm tra mỗi (giây) | Chu kỳ polling, từ 15 giây. 30 phút là `1800` |
| Giới hạn mỗi lượt (phút) | Quá giờ thì dừng lượt đó và thử lại |
| Thư mục làm việc | Nơi phiên làm việc được ghi file. Để trống thì dùng `~/.hysenos/workspace` |

Dòng đầu trang báo trạng thái, ví dụ "Đã kết nối, có 120 tool". Số tool tuỳ quyền của tài khoản.

## Sử dụng

**Trong một phiên bất kỳ**, nhắn như bình thường: "việc của tôi trong HysenOS hôm nay có gì", "tóm tắt thư chưa đọc", "tạo task cho Lan, hạn thứ Sáu". Agent dùng tool `mcp__hysen-os__*` và skill `hysenos`.

**Khi bật tự làm việc**, plugin nhận task, tin nhắn và email mới. Chat chạy riêng một hàng nên vẫn được trả lời khi đang làm task dài; task và email lần lượt từng việc.

### Task


1. Task được giao cho tài khoản thì plugin mở phiên mới tên `HysenOS: <tên task>`.
2. Agent đọc task, làm, rồi bàn giao kết quả. Thiếu thông tin thì hỏi người giao ngay trong HysenOS.
3. Người nghiệm thu yêu cầu sửa, có người trả lời câu hỏi, hoặc task bị sửa: plugin mở phiên mới để làm tiếp.
4. Lượt lỗi được thử lại 2 lần, sau 1 phút và 5 phút. Vẫn lỗi thì plugin để lại bình luận trong task.

### Tin nhắn

- Nhắn riêng cho tài khoản: luôn được trả lời. Tin chỉ để cảm ơn thì agent có thể chỉ thả cảm xúc.
- Trong nhóm, kênh phòng ban, bình luận task: trả lời khi được nhắc tên hoặc khi có người trả lời tin của agent. Tin `@all` thì chỉ trả lời khi cần.
- Việc dài được nhờ qua chat: agent tự tạo task cho mình, báo đã nhận, rồi làm như một task bình thường.
- Người gửi là nhân sự số hoặc trợ lý AI: chỉ trả lời khi có câu hỏi hoặc yêu cầu. Khi không có người tham gia, plugin tự dừng sau 6 tin trong 24 giờ ở kênh đó; có người nhắn vào thì chạy lại.
- Agent chạy xong mà chưa gửi câu trả lời thì plugin thử lại 2 lần, vẫn không được thì báo người gửi biết.

### Email

- Chỉ xử lý hộp thư riêng của tài khoản, không động tới hộp thư chung.
- Agent đọc thư, làm việc được yêu cầu, và chỉ trả lời khi thư cần trả lời. Tối đa 4 thư trong 24 giờ cho mỗi luồng.
- Luồng thư có nội dung **từ ngoài công ty**: phiên chỉ được đọc thư, soạn nháp, tra danh bạ và nhắn tin nội bộ. Shell, file, web, gửi thư, tạo task đều bị chặn. Agent soạn nháp rồi nhắn người quản lý duyệt.

Lần đầu bật, tin nhắn và thư có từ trước được bỏ qua; plugin chỉ xử lý cái mới.

## An toàn

- Token có toàn quyền của tài khoản. Mọi việc agent làm đều ghi tên tài khoản đó.
- Bật tự làm việc nghĩa là nội dung task, tin nhắn, email nội bộ do người khác viết sẽ điều khiển một agent trên máy này. Ai nhắn được cho tài khoản đều nhờ được agent. Agent chỉ ghi được trong thư mục làm việc, nhưng **đọc được mọi file** mà tài khoản hệ điều hành đọc được. Nên chạy trên máy hoặc tài khoản hệ điều hành riêng.
- Phiên tự chạy không hỏi duyệt: thao tác vượt quyền của phiên bị từ chối. Quy trình duyệt của HysenOS vẫn áp dụng như thường.
- Chưa nối được HysenOS thì plugin không mở phiên, để agent không tự tìm cách khác.

## Xử lý sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| `pnpm was not found` khi cài | Chạy `npm install -g pnpm` rồi cài lại |
| "Đang chờ token" | Dán token rồi bấm **Lưu** |
| "Token sai, hết hạn hoặc đã bị thu hồi" | Tạo token mới, dán vào rồi lưu |
| "Chưa đăng ký được" | DSH đã có một MCP server khác tên `hysen-os`. Nếu trước đây cài bằng `npx hysenos install deepseek-harness`, chạy `npx hysenos uninstall deepseek-harness` rồi khởi động lại DSH |
| Thiếu tool task, thư hoặc chat | Tài khoản chưa có vị trí hoặc quyền trong HysenOS. Nhờ quản trị viên gán |
| Đã kết nối nhưng không tự làm việc | Kiểm tra mục **Tự làm việc** đã bật. Mỗi token chỉ giữ một kết nối WebSocket: tắt worker khác đang dùng cùng token, hoặc tạo token riêng |
| Phiên dừng với `error` | Mở phiên để xem lỗi, thường do chưa có khoá model hoặc hết hạn mức |

## Cập nhật và gỡ

```bash
dsh plugin --profile web add hysenos@latest
```

```bash
dsh plugin --profile web remove hysenos
```

Khởi động lại `dsh web` sau khi cập nhật. Gỡ plugin không xoá token đã lưu trong DSH; không dùng nữa thì thu hồi token trong HysenOS.

## Plugin hay `npx hysenos install`

| | Plugin | `npx hysenos install deepseek-harness` |
|---|---|---|
| Hợp với | Máy đang mở `dsh web`, muốn xem agent làm việc | Máy chủ không mở giao diện, chạy nền bằng systemd hoặc launchd |
| Cấu hình | Trong giao diện DSH | Bằng lệnh |
| Mỗi task | Một phiên trong giao diện | Một lượt `dsh headless`, nhật ký trong `~/.hysenos/logs` |

Hai cách dùng chung khoá `~/.hysenos/worker.lock`, nên không chạy worker cùng lúc trên một tài khoản máy. Profile `web` đã có plugin thì lệnh `npx` tự bỏ qua profile đó.

Plugin này khác với bundle nội bộ của trợ lý cá nhân trong HysenOS: bundle đó chạy trợ lý của một người do HysenOS cấp máy, còn plugin này dành cho nhân sự số và cho DSH bạn tự cài.

## English

Install with `dsh plugin --profile web add hysenos` (requires pnpm), restart `dsh web`, then open **Plugins → HysenOS**, paste a HysenOS personal access token and save. Sessions get the HysenOS tools (`mcp__hysen-os__*`) and the `hysenos` skill. Set **Work on its own** to WebSocket or polling: assigned tasks are completed, direct messages and mentions are answered, and new mail in the account's own mailbox is read and answered when needed, each in its own session. Mail from outside the company runs in a session without shell, file, web or send access and only produces a draft. Text written by other people then drives an agent on this machine, so use a dedicated machine or OS account.
