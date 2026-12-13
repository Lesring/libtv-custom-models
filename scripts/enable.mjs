#!/usr/bin/env node
/**
 * 一键启用：定位 LibTV → 写路径 → 准备 .env → patch → 启动 shim
 */
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import {
  packageRoot,
  resolveDesktopRoot,
  resolveLibtvRoot,
  writeDesktopRoot,
  loadModelsConfig,
} from "../src/paths.js";

function existsLibtv(desktopRoot) {
  return fs.existsSync(path.join(desktopRoot, "resources", "liblibtv"));
}

function guessDesktopRoots() {
  const guesses = [
    resolveDesktopRoot(),
    path.resolve(packageRoot, ".."),
    "D:\\LibTV Desktop",
    "C:\\LibTV Desktop",
    path.join(process.env.LOCALAPPDATA || "", "Programs", "LibTV Desktop"),
    path.join(process.env.ProgramFiles || "", "LibTV Desktop"),
  ];
  const out = [];
  const seen = new Set();
  for (const g of guesses) {
    if (!g) continue;
    const abs = path.resolve(g);
    if (seen.has(abs)) continue;
    seen.add(abs);
    if (existsLibtv(abs)) out.push(abs);
  }
  return out;
}

async function ensureDesktopRoot() {
  const current = resolveDesktopRoot();
  if (existsLibtv(current)) {
    writeDesktopRoot(current);
    return current;
  }
  const guesses = guessDesktopRoots();
  if (guesses.length === 1) {
    writeDesktopRoot(guesses[0]);
    console.log(`已自动定位 LibTV: ${guesses[0]}`);
    return guesses[0];
  }

  const rl = readline.createInterface({ input, output });
  try {
    console.log("未找到 LibTV Desktop 安装目录。");
    if (guesses.length) {
      console.log("候选：");
      guesses.forEach((g, i) => console.log(`  [${i + 1}] ${g}`));
    }
    const answer = (await rl.question("请输入 LibTV Desktop 根目录（含 LibTV Desktop.exe）: ")).trim();
    const picked =
      /^\d+$/u.test(answer) && guesses[Number(answer) - 1]
        ? guesses[Number(answer) - 1]
        : answer;
    if (!picked || !existsLibtv(picked)) {
      throw new Error(`无效目录（缺少 resources/liblibtv）: ${picked}`);
    }
    writeDesktopRoot(picked);
    return path.resolve(picked);
  } finally {
    rl.close();
  }
}

function ensureEnv() {
  const envPath = path.join(packageRoot, ".env");
  const example = path.join(packageRoot, ".env.example");
  if (!fs.existsSync(envPath)) {
    if (!fs.existsSync(example)) throw new Error("缺少 .env.example");
    fs.copyFileSync(example, envPath);
    console.log("已创建 .env，请填入 VIDEO_API_KEY / FREEAI_API_KEY");
  }
  const text = fs.readFileSync(envPath, "utf8");
  const hasVivix = /^\s*VIDEO_API_KEY\s*=\s*\S+/mu.test(text);
  const hasFreeai = /^\s*FREEAI_API_KEY\s*=\s*\S+/mu.test(text);
  if (!hasVivix && !hasFreeai) {
    console.warn("警告: .env 里还没有可用的 API Key，生成时会失败。");
  }
}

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

function patchAll() {
  // Re-patch in place. Avoid blind --undo: after LibTV updates, old
  // *.pre-client-inject.bak can be from a previous build and would
  // overwrite the new chunks with stale JS.
  runNode(path.join(packageRoot, "scripts", "patch-libtv.mjs"));
  runNode(path.join(packageRoot, "scripts", "patch-client-inject.mjs"));
  // Do NOT patch the agent kernel by default. The kernel requires every
  // desktop remote service (vfs/metrics/...) to share the LLM gateway origin
  // over HTTPS, so a local http shim makes the kernel fail to start.
  // Use LibTV's own BYOK (Settings → Models) for agent LLM traffic instead.
  if (process.env.LIBTV_PATCH_AGENT === "1") {
    console.log("警告: LIBTV_PATCH_AGENT=1 会让内核要求 vfs 与 llm 同源，通常无法启动。");
    runNode(path.join(packageRoot, "scripts", "patch-agent.mjs"));
  }
}

function stopPreviousShim() {
  const pidFile = path.join(packageRoot, ".shim.pid");
  if (!fs.existsSync(pidFile)) return;
  const pid = Number(fs.readFileSync(pidFile, "utf8").trim());
  if (pid > 0) {
    try {
      process.kill(pid);
      console.log(`已停止旧 shim pid=${pid}`);
    } catch {
      /* already exited */
    }
  }
  fs.unlinkSync(pidFile);
}

function startShimDetached() {
  stopPreviousShim();
  const logDir = path.join(packageRoot, "logs");
  fs.mkdirSync(logDir, { recursive: true });
  const out = fs.openSync(path.join(logDir, "shim.out.log"), "a");
  const err = fs.openSync(path.join(logDir, "shim.err.log"), "a");
  const child = spawn(process.execPath, [path.join(packageRoot, "src", "server.js")], {
    cwd: packageRoot,
    detached: true,
    stdio: ["ignore", out, err],
    env: process.env,
  });
  child.unref();
  fs.writeFileSync(path.join(packageRoot, ".shim.pid"), String(child.pid), "utf8");
  return child.pid;
}

async function main() {
  console.log("=== LibTV 自定义模型 · 一键启用 ===\n");
  const desktop = await ensureDesktopRoot();
  const libtv = resolveLibtvRoot();
  console.log(`Desktop: ${desktop}`);
  console.log(`LibTV resources: ${libtv}`);

  ensureEnv();
  const { models } = loadModelsConfig();
  console.log(`自定义模型数: ${models.length}`);
  for (const m of models) {
    console.log(`  - ${m.id} [${m.kind || "video"}/${m.provider}] ${m.displayName || ""}`);
  }

  console.log("\n正在 patch LibTV…");
  patchAll();

  console.log("\n正在启动本地 shim…");
  const pid = startShimDetached();
  console.log(`shim 已后台启动 (pid=${pid})`);
  console.log("健康检查: http://127.0.0.1:18787/health");
  console.log("\n请完全退出并重新打开 LibTV Desktop。");
  console.log("生图、生视频里会多出「自定义」模型；Agent 对话走 .env 里的 AGENT_MODEL，不走平台积分。");
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
