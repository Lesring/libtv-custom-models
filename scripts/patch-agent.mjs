/**
 * Point the desktop agent LLM at the local shim so chat does not use
 * LibTV platform credits. The shim forwards /v1/chat/completions to the
 * OpenAI-compatible endpoint in .env (AGENT_* / FREEAI_*).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import "../src/env.js";
import { resolveDesktopRoot } from "../src/paths.js";

const undo = process.argv.includes("--undo");
const desktop = resolveDesktopRoot();
const canda = path.join(desktop, "resources", "canda");
const manifestPath = path.join(canda, "manifest.json");
const kernelNames = ["kernel.json", "kernel.kol.json", "kernel.pre.json", "kernel.test.json"];

if (!fs.existsSync(canda)) {
  console.error(`未找到 canda 目录: ${canda}`);
  process.exit(1);
}

function backupOnce(file) {
  const bak = `${file}.pre-agent.bak`;
  if (!fs.existsSync(bak)) fs.copyFileSync(file, bak);
  return bak;
}

function restore(file) {
  const bak = `${file}.pre-agent.bak`;
  if (!fs.existsSync(bak)) return false;
  fs.copyFileSync(bak, file);
  return true;
}

function agentModel() {
  return process.env.AGENT_MODEL?.trim() || "deepseek-v4-flash";
}

function shimBase() {
  const host = process.env.HOST?.trim() || "127.0.0.1";
  const port = process.env.PORT?.trim() || "18787";
  return `http://${host}:${port}/v1`;
}

function patchKernel(kernel) {
  kernel.llm = kernel.llm && typeof kernel.llm === "object" ? kernel.llm : {};
  kernel.llm.base_url = shimBase();
  kernel.llm.gateway_protocol = "openai_compatible";
  kernel.llm.api_key = "local-shim";
  const model = agentModel();
  const agents = kernel.agents?.agents;
  if (Array.isArray(agents)) {
    for (const agent of agents) {
      if (agent && typeof agent === "object") agent.model = model;
    }
  }
  return kernel;
}

function ensureRegistry(model) {
  const file = path.join(canda, "config", "model_registry.yaml");
  if (!fs.existsSync(file)) return false;
  const text = fs.readFileSync(file, "utf8");
  if (text.includes(`"${model}"`) || text.includes(`'${model}'`)) return false;
  backupOnce(file);
  const block = `
  "${model}":
    family: gpt
    context_window_size: 131072
    max_output_tokens: 16384
`;
  fs.writeFileSync(file, `${text.replace(/\s*$/u, "\n")}${block}`, "utf8");
  return true;
}

function updateManifest(changedRelPaths) {
  if (!fs.existsSync(manifestPath)) return;
  backupOnce(manifestPath);
  let text = fs.readFileSync(manifestPath, "utf8");
  for (const rel of changedRelPaths) {
    const abs = path.join(canda, rel);
    const buf = fs.readFileSync(abs);
    const sha = crypto.createHash("sha256").update(buf).digest("hex");
    const escaped = rel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(
      `(\\{"path":"${escaped}","sha256":")[a-f0-9]+(","size":)\\d+`,
    );
    if (!re.test(text)) {
      throw new Error(`manifest 里没有 ${rel}`);
    }
    text = text.replace(re, `$1${sha}$2${buf.length}`);
  }
  fs.writeFileSync(manifestPath, text, "utf8");
}

if (undo) {
  let restored = 0;
  for (const name of kernelNames) {
    if (restore(path.join(canda, "config", name))) restored += 1;
  }
  if (restore(path.join(canda, "config", "model_registry.yaml"))) restored += 1;
  if (restore(manifestPath)) restored += 1;
  console.log(restored ? `已还原 Agent 配置（${restored} 个文件）` : "没有需要还原的 Agent 配置");
  process.exit(0);
}

const changed = [];
for (const name of kernelNames) {
  const file = path.join(canda, "config", name);
  if (!fs.existsSync(file)) continue;
  backupOnce(file);
  const kernel = JSON.parse(fs.readFileSync(file, "utf8"));
  patchKernel(kernel);
  fs.writeFileSync(file, `${JSON.stringify(kernel, null, 2)}\n`, "utf8");
  changed.push(`config/${name}`);
  console.log(`agent patched: config/${name} -> ${shimBase()} model=${agentModel()}`);
}

if (ensureRegistry(agentModel())) {
  changed.push("config/model_registry.yaml");
  console.log(`model registry: added ${agentModel()}`);
}

updateManifest(changed);
console.log("Agent 对话将走本地 shim，不再使用平台 token gateway 额度。");
