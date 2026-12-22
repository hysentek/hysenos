#!/usr/bin/env node
import { main } from "../src/cli.mjs";

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code ?? 0; },
  (err) => {
    console.error(`Lỗi: ${err?.message ?? err}`);
    if (process.env.HYSENOS_DEBUG) console.error(err?.stack);
    // 78: lỗi token/tài khoản, service không tự khởi động lại.
    process.exitCode = err?.exitCode ?? 1;
  },
);
