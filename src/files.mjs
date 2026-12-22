// Đọc/ghi file cấu hình của người dùng: ghi nguyên tử, quyền 0600 (vì chứa token), giữ symlink.
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const readText = (path) => (existsSync(path) ? readFileSync(path, "utf8") : null);

export function writePrivate(path, text) {
  const target = existsSync(path) ? realpathSync(path) : path;
  mkdirSync(dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  writeFileSync(temp, text, { mode: 0o600 });
  chmodSync(temp, 0o600);
  renameSync(temp, target);
}

/** Sửa một file JSON; file không phải JSON thuần (vd có chú thích) thì báo lỗi, không ghi đè. */
export function editJson(path, edit) {
  const text = readText(path);
  let data = {};
  if (text !== null && text.trim() !== "") {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`${path} không phải JSON thuần (có thể có chú thích) nên không tự sửa. Chạy "hysenos config" để lấy đoạn cấu hình và dán tay.`);
    }
    if (data === null || typeof data !== "object" || Array.isArray(data)) throw new Error(`${path} không phải một object JSON.`);
  }
  edit(data);
  writePrivate(path, `${JSON.stringify(data, null, 2)}\n`);
}

const BEGIN = "# >>> hysenos (tự sinh, đừng sửa trong khối này)";
const END = "# <<< hysenos";

/** Bỏ khối do hysenos quản lý khỏi file văn bản (TOML/YAML/.env). */
export function withoutBlock(text) {
  const start = text.indexOf(BEGIN);
  if (start < 0) return text;
  const end = text.indexOf(END, start);
  if (end < 0) throw new Error("Khối cấu hình hysenos bị hỏng (thiếu dòng kết thúc). Xoá khối đó rồi chạy lại.");
  return text.slice(0, start).replace(/\n+$/, "\n") + text.slice(end + END.length).replace(/^\n/, "");
}

export function withBlock(text, block) {
  const rest = withoutBlock(text);
  const head = rest === "" || rest.endsWith("\n") ? rest : `${rest}\n`;
  return `${head}${head.trim() === "" ? "" : "\n"}${BEGIN}\n${block.trimEnd()}\n${END}\n`;
}
