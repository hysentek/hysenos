import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { readText, writePrivate } from "./files.mjs";

export const DEFAULT_URL = "https://os.hysensi.com";
export const SERVER_NAME = "hysen-os";

export const home = () => (process.env.HYSENOS_HOME ? resolve(process.env.HYSENOS_HOME) : join(homedir(), ".hysenos"));
export const configPath = () => join(home(), "config.json");
/** Bản CLI được chép về máy, để worker/service không phụ thuộc cache tạm của npx. */
export const appDir = () => join(home(), "app");

/** Tên service riêng khi dùng HYSENOS_HOME khác mặc định (nhiều nhân sự số trên một máy). */
export function serviceName() {
  if (!process.env.HYSENOS_HOME || home() === join(homedir(), ".hysenos")) return "hysenos-worker";
  return `hysenos-worker-${createHash("sha256").update(home()).digest("hex").slice(0, 8)}`;
}

export function loadConfig() {
  const text = readText(configPath());
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${configPath()} bị hỏng. Chạy lại "hysenos install".`);
  }
}

export function requireConfig() {
  const config = loadConfig();
  if (!config?.token) throw new Error('Chưa cài. Chạy: npx hysenos install claude-code (hoặc deepseek-harness).');
  return config;
}

export const saveConfig = (config) => writePrivate(configPath(), `${JSON.stringify(config, null, 2)}\n`);

/** Chuẩn hoá địa chỉ HysenOS; chỉ cho http với máy cục bộ để token không đi qua mạng dạng rõ. */
export function normalizeUrl(value) {
  let url;
  try {
    url = new URL(/^https?:\/\//.test(value) ? value : `https://${value}`);
  } catch {
    throw new Error(`Địa chỉ HysenOS không hợp lệ: ${value}`);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !local) throw new Error("Địa chỉ HysenOS phải dùng https.");
  return url.origin;
}

export function checkToken(value) {
  const token = (value ?? "").trim();
  if (!/^hys_[A-Za-z0-9_-]{8,}$/.test(token)) {
    throw new Error('Token không đúng dạng. Token HysenOS bắt đầu bằng "hys_pat_" (tài khoản) hoặc "hys_" (agent).');
  }
  return token;
}

export const maskToken = (token) => `${token.slice(0, 12)}…`;

export function mcpUrl(config) {
  return `${config.url}/mcp${config.toolsets ? `?toolsets=${encodeURIComponent(config.toolsets).replaceAll("%2C", ",")}` : ""}`;
}
