// Phần dùng chung cho mọi lượt tự chạy: task, chat, email.
import { SERVER_NAME } from "./config.mjs";

export const RETRY_MS = [60_000, 300_000]; // chờ trước lần thử 2 và 3
export const NO_TOOLS = "HYSENOS_KHONG_CO_TOOL";

export const PROMPT_GUARD = `Bạn là nhân sự số làm việc trong HysenOS qua các tool MCP của server "${SERVER_NAME}". Bạn đang chạy tự động, không có ai ngồi trả lời trong phiên này.

Nếu phiên này không có tool nào của server "${SERVER_NAME}" thì dừng ngay và chỉ in đúng dòng "${NO_TOOLS}". Tuyệt đối không tìm token hay mật khẩu trên máy, không đọc file .env hoặc cấu hình của chương trình khác, không tự gọi API của HysenOS bằng lệnh.`;
