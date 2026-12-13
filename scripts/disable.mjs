#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { packageRoot, resolveLibtvRoot } from "../src/paths.js";

function runNode(script, args = []) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: packageRoot,
    stdio: "inherit",
    env: process.env,
  });
  if (result.status !== 0) {
    throw new Error(`${path.basename(script)} 失败 (code=${result.status})`);
  }
}

const libtv = resolveLibtvRoot();
if (!fs.existsSync(libtv)) {
  console.error(`未找到 LibTV 资源: ${libtv}`);
  process.exit(1);
}

console.log("=== 还原 LibTV patch 并停止 shim ===\n");
runNode(path.join(packageRoot, "scripts", "patch-client-inject.mjs"), ["--undo"]);
runNode(path.join(packageRoot, "scripts", "patch-libtv.mjs"), ["--undo"]);
runNode(path.join(packageRoot, "scripts", "patch-agent.mjs"), ["--undo"]);

const pidFile = path.join(packageRoot, ".shim.pid");
if (fs.existsSync(pidFile)) {
  const pid = Number(fs.readFileSync(pidFile, "utf8").trim());
  if (pid > 0) {
    try {
      process.kill(pid);
      console.log(`已停止 shim pid=${pid}`);
    } catch {
      console.log(`shim pid=${pid} 可能已退出`);
    }
  }
  fs.unlinkSync(pidFile);
}

console.log("完成。请重启 LibTV Desktop。");
