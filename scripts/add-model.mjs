#!/usr/bin/env node
/**
 * 新增自定义视频模型（写入 models.json）。
 *
 * 用法：
 *   node scripts/add-model.mjs
 *   node scripts/add-model.mjs --id custom-foo --provider freeai --name "我的模型" --alias Foo
 *   node scripts/add-model.mjs --list
 */
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { loadModelsConfig, saveModelsConfig } from "../src/paths.js";

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--list") out.list = true;
    else if (a === "--help" || a === "-h") out.help = true;
    else if (a.startsWith("--") && i + 1 < argv.length) {
      out[a.slice(2)] = argv[++i];
    } else {
      out._.push(a);
    }
  }
  return out;
}

function slugify(text) {
  return String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[^\w\u4e00-\u9fff-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 48);
}

function printHelp() {
  console.log(`新增自定义模型

交互：
  node scripts/add-model.mjs

参数：
  --id            模型 ID，建议 custom-xxx
  --kind          image | video，默认 video
  --provider      vivix | freeai
  --name          列表显示名
  --alias         底部栏短名
  --description   描述
  --upstream      上游真实模型名（可选）
  --list          列出当前模型
`);
}

function listModels() {
  const { models } = loadModelsConfig();
  if (!models.length) {
    console.log("(空) 还没有自定义模型");
    return;
  }
  for (const m of models) {
    console.log(`- ${m.id}  [${m.kind || "video"}/${m.provider}]  ${m.displayName || m.name}`);
  }
}

async function ask(rl, label, fallback = "") {
  const tip = fallback ? `${label} [${fallback}]: ` : `${label}: `;
  const v = (await rl.question(tip)).trim();
  return v || fallback;
}

async function interactive() {
  const rl = readline.createInterface({ input, output });
  try {
    console.log("=== 新增 LibTV 自定义模型 ===\n");
    const kind = (await ask(rl, "类型 (image / video)", "video")).toLowerCase();
    if (!["image", "video"].includes(kind)) throw new Error("类型仅支持 image 或 video");
    const provider = (
      await ask(rl, "Provider (vivix / freeai)", "freeai")
    ).toLowerCase();
    if (!["vivix", "freeai"].includes(provider)) {
      throw new Error("provider 仅支持 vivix 或 freeai");
    }
    const displayName = await ask(rl, "显示名称", "我的自定义模型");
    const alias = await ask(rl, "短名（底部栏）", provider === "vivix" ? "Vivix" : "Custom");
    const defaultId = `custom-${provider}-${slugify(alias) || "model"}`;
    const id = await ask(rl, "模型 ID", defaultId);
    const description = await ask(
      rl,
      "描述",
      provider === "vivix" ? "走本地 shim → Vivix" : "走本地 shim → FreeAI",
    );
    const upstreamModel = await ask(
      rl,
      "上游模型名（可选）",
      provider === "vivix" ? "vivix-w1.2" : "seedance-2-0-manju-special",
    );
    return { id, kind, provider, displayName, alias, description, upstreamModel };
  } finally {
    rl.close();
  }
}

function fromArgs(args) {
  const kind = String(args.kind || "video").toLowerCase();
  const provider = String(args.provider || "freeai").toLowerCase();
  const displayName = args.name || args.displayName || "我的自定义模型";
  const alias = args.alias || (provider === "vivix" ? "Vivix" : "Custom");
  const id = args.id || `custom-${kind}-${provider}-${slugify(alias) || "model"}`;
  return {
    id,
    kind,
    provider,
    displayName,
    alias,
    description: args.description || "",
    upstreamModel: args.upstream || args.upstreamModel || "",
  };
}

function upsertModel(model) {
  const id = String(model.id || "").trim();
  const provider = String(model.provider || "").trim().toLowerCase();
  const kind = String(model.kind || "video").trim().toLowerCase() === "image" ? "image" : "video";
  if (!id) throw new Error("缺少 id");
  if (!["vivix", "freeai"].includes(provider)) {
    throw new Error("provider 仅支持 vivix 或 freeai");
  }
  if (kind === "image" && provider !== "freeai") {
    throw new Error("生图模型目前只支持 freeai");
  }
  const entry = {
    id,
    kind,
    provider,
    displayName: String(model.displayName || id).trim(),
    alias: String(model.alias || provider).trim(),
    description: String(model.description || "").trim(),
    upstreamModel: String(model.upstreamModel || "").trim(),
  };
  const cfg = loadModelsConfig();
  const idx = cfg.models.findIndex((m) => m.id === entry.id);
  if (idx >= 0) cfg.models[idx] = entry;
  else cfg.models.push(entry);
  saveModelsConfig(cfg);
  return { entry, updated: idx >= 0 };
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  printHelp();
  process.exit(0);
}
if (args.list) {
  listModels();
  process.exit(0);
}

const model =
  args.id || args.name || args.provider
    ? fromArgs(args)
    : await interactive();

const { entry, updated } = upsertModel(model);
console.log(`\n已${updated ? "更新" : "新增"}: ${entry.id}`);
console.log(`  名称: ${entry.displayName}`);
console.log(`  Provider: ${entry.provider}`);
console.log("\n下一步：");
console.log("  1. 确认 .env 里对应 API Key 已填写");
console.log("  2. 运行 一键启用.bat（会重新 patch 并启动 shim）");
console.log("  3. 完全退出并重启 LibTV Desktop");
