import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const text = fs.readFileSync(filePath, "utf8");
  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv(path.join(root, ".env"));

function required(name) {
  const value = process.env[name]?.trim();
  return value || "";
}

export const env = {
  root,
  host: process.env.HOST?.trim() || "127.0.0.1",
  port: Number(process.env.PORT || 18787),
  defaultProvider: (process.env.DEFAULT_VIDEO_PROVIDER || "freeai").trim().toLowerCase(),
  vivix: {
    apiKey: required("VIDEO_API_KEY"),
    baseUrl: (process.env.VIDEO_BASE_URL || "https://api.vivix.ai").replace(/\/+$/u, ""),
    model: process.env.VIDEO_MODEL?.trim() || "vivix-w1.2",
  },
  freeai: {
    apiKey: required("FREEAI_API_KEY"),
    baseUrl: (process.env.FREEAI_BASE_URL || "https://freeai.token6688.com").replace(/\/+$/u, ""),
    model: process.env.FREEAI_VIDEO_MODEL?.trim() || "seedance-2-0-manju-special",
    imageModel: process.env.FREEAI_IMAGE_MODEL?.trim() || "gpt-image-2",
    mcpUrl: process.env.FREEAI_MCP_URL?.trim() || "",
  },
  agent: {
    apiKey: required("AGENT_API_KEY") || required("FREEAI_API_KEY"),
    baseUrl: (
      process.env.AGENT_BASE_URL?.trim() ||
      `${(process.env.FREEAI_BASE_URL || "https://freeai.token6688.com").replace(/\/+$/u, "")}/v1`
    ).replace(/\/+$/u, ""),
    model: process.env.AGENT_MODEL?.trim() || "deepseek-flash",
  },
  forceAll: {
    enabled: /^(1|true|yes|on)$/iu.test(process.env.FORCE_CUSTOM_ALL?.trim() || ""),
    imageModel: process.env.FORCE_IMAGE_MODEL?.trim() || "custom-freeai-image",
    videoModel: process.env.FORCE_VIDEO_MODEL?.trim() || "custom-freeai-seedance",
  },
};

export function assertProviderKeys(provider) {
  if (provider === "vivix" && !env.vivix.apiKey) {
    throw new Error("缺少 VIDEO_API_KEY");
  }
  if (provider === "freeai" && !env.freeai.apiKey) {
    throw new Error("缺少 FREEAI_API_KEY");
  }
}
