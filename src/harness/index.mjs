import claudeCode from "./claude-code.mjs";
import deepseekHarness from "./deepseek-harness.mjs";
import { codex, cursor, gemini, opencode } from "./others.mjs";

export const HARNESSES = [claudeCode, deepseekHarness, codex, gemini, cursor, opencode];

export function findHarness(name) {
  const key = name.toLowerCase();
  const found = HARNESSES.find((harness) => harness.id === key || harness.aliases.includes(key));
  if (!found) throw new Error(`Chưa hỗ trợ harness "${name}". Đang có: ${HARNESSES.map((harness) => harness.id).join(", ")}.`);
  return found;
}
