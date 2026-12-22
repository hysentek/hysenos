import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkToken, mcpUrl, normalizeUrl } from "../src/config.mjs";
import { editJson, withBlock, withoutBlock } from "../src/files.mjs";
import { addPatch, removePatch } from "../src/harness/deepseek-harness.mjs";

const config = { url: "https://os.example.com", token: "hys_pat_test1234" };
const EMPTY = "# Lớp patch của bạn\n[]\n";

test("khối cấu hình: thêm lại không nhân đôi, gỡ thì trả nguyên nội dung cũ", () => {
  const original = "a = 1\n";
  const once = withBlock(original, "b = 2");
  assert.equal(withBlock(once, "b = 2"), once);
  assert.match(once, /a = 1\n[\s\S]*b = 2/);
  assert.equal(withoutBlock(once), original);
});

test("DSH: patch rỗng [] được thay, gỡ thì trở lại []", () => {
  const added = addPatch(EMPTY, config);
  assert.doesNotMatch(added, /^\[\]/m);
  assert.match(added, /\$\{credential:HYSENOS_MCP_TOKEN\}/);
  assert.doesNotMatch(added, /hys_pat_/);
  assert.equal(addPatch(added, config), added);
  assert.match(removePatch(added), /^# Lớp patch của bạn\n\[\]\n$/);
});

test("DSH: giữ mục có sẵn; chỉ headless bật kho khoá và dừng khi mất MCP", () => {
  const added = addPatch("- id: hmr\n  disabled: true\n", config, true);
  assert.match(added, /^- id: hmr/);
  assert.match(added, /failOnStartupError: true/);
  assert.match(added, /- id: credentials\n {2}disabled: false/);
  assert.doesNotMatch(addPatch(EMPTY, config), /disabled: false/);
  assert.throws(() => addPatch("[{ id: x }]\n", config), /không tự sửa/);
});

test("JSON: giữ khoá khác, quyền 0600, không đụng file có chú thích", () => {
  const file = join(mkdtempSync(join(tmpdir(), "hysenos-")), "mcp.json");
  writeFileSync(file, '{"mcpServers":{"khac":{"url":"x"}}}');
  editJson(file, (data) => { data.mcpServers["hysen-os"] = {}; });
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, "utf8")).mcpServers), ["khac", "hysen-os"]);
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);
  writeFileSync(file, "{ // chú thích\n}");
  assert.throws(() => editJson(file, () => {}), /JSON thuần/);
  assert.equal(readFileSync(file, "utf8"), "{ // chú thích\n}");
});

test("địa chỉ và token", () => {
  assert.equal(normalizeUrl("os.example.com/abc"), "https://os.example.com");
  assert.equal(normalizeUrl("http://localhost:3060"), "http://localhost:3060");
  assert.throws(() => normalizeUrl("http://os.example.com"), /https/);
  assert.equal(checkToken(" hys_pat_test1234\n"), "hys_pat_test1234");
  assert.throws(() => checkToken("abc"), /không đúng dạng/);
  assert.equal(mcpUrl({ ...config, toolsets: "task,chat" }), "https://os.example.com/mcp?toolsets=task,chat");
});
