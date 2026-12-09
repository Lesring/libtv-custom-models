/** Custom video models — loaded from models.json */

import { loadModelsConfig } from "./paths.js";

function normalizeModel(raw) {
  const id = String(raw.id || "").trim();
  const provider = String(raw.provider || "").trim().toLowerCase();
  if (!id || !provider) return null;
  return {
    id,
    provider,
    displayName: String(raw.displayName || raw.name || id).trim(),
    alias: String(raw.alias || provider).trim(),
    description: String(raw.description || "").trim(),
    upstreamModel: String(raw.upstreamModel || "").trim(),
  };
}

export function getCustomModels() {
  return loadModelsConfig().models.map(normalizeModel).filter(Boolean);
}

export const CUSTOM_MODELS = getCustomModels();

export const CUSTOM_MODEL_IDS = new Set(CUSTOM_MODELS.map((m) => m.id));

export function resolveCustomProvider(modelId) {
  const id = String(modelId || "");
  const hit = getCustomModels().find((m) => m.id === id);
  if (hit) return hit.provider;
  if (id.startsWith("custom-vivix")) return "vivix";
  if (id.startsWith("custom-freeai")) return "freeai";
  return null;
}

function parseMeta(tool) {
  if (!tool?.metadata) return null;
  if (typeof tool.metadata === "object") return { ...tool.metadata };
  try {
    return JSON.parse(tool.metadata);
  } catch {
    return null;
  }
}

function stringifyMeta(meta) {
  return JSON.stringify(meta);
}

const PREFERRED_VIDEO_TEMPLATES = [
  "star-video2.5-flash",
  "star-video2.5",
  "wanx3.0",
  "star-video2",
  "kling-v4",
];

function isGenerativeVideoMeta(meta) {
  if (!meta || typeof meta !== "object") return false;
  const settings = meta.config?.settings;
  if (settings && typeof settings === "object") {
    const keys = Object.keys(settings);
    if (
      keys.some((k) =>
        /^(text2video|image2video|singleImage2video|mixed2video|frames2video)$/u.test(k),
      )
    ) {
      return true;
    }
  }
  const modeItems = meta.properties?.modeType?.items;
  if (modeItems && typeof modeItems === "object") {
    return Object.keys(modeItems).some((k) =>
      /^(image2video|singleImage2video|mixed2video|frames2video|text2video)$/u.test(k),
    );
  }
  return false;
}

function pickVideoTemplate(tools) {
  if (!Array.isArray(tools)) return null;
  const videos = tools.filter((t) => {
    if (String(t.type || "").toLowerCase() !== "video") return false;
    const key = String(t.toolKey || "");
    if (key.startsWith("custom-")) return false;
    const meta = parseMeta(t);
    if (String(meta?.modelKey || "").startsWith("custom-")) return false;
    return isGenerativeVideoMeta(meta);
  });
  if (!videos.length) return null;

  for (const prefer of PREFERRED_VIDEO_TEMPLATES) {
    const hit = videos.find((t) => {
      const meta = parseMeta(t);
      return t.toolKey === prefer || meta?.modelKey === prefer;
    });
    if (hit) return hit;
  }

  // Prefer the richest generative schema, not the smallest (which can be
  // subtitle-eraser / matting utilities incorrectly typed as "video").
  const ranked = [...videos].sort((a, b) => {
    const am = JSON.stringify(a.metadata || "").length;
    const bm = JSON.stringify(b.metadata || "").length;
    return bm - am;
  });
  return ranked[0] || null;
}

function applyDisplayName(meta, displayName) {
  const next = { ...meta };
  for (const key of ["modelName", "name", "title", "label", "displayName", "showName"]) {
    if (key in next || key === "modelName" || key === "name" || key === "displayName") {
      next[key] = displayName;
    }
  }
  if (next.nameI18n && typeof next.nameI18n === "object") {
    next.nameI18n = { ...next.nameI18n, zh: displayName, en: displayName, "zh-CN": displayName };
  }
  if (next.i18n && typeof next.i18n === "object") {
    next.i18n = { ...next.i18n, name: displayName };
  }
  return next;
}

export function buildCustomTool(templateTool, custom) {
  const baseMeta = parseMeta(templateTool) || {
    modelKey: custom.id,
    modelVendor: "custom",
    modelName: custom.displayName,
    generateTypes: ["text2video", "image2video", "mixed2video"],
    properties: {
      prompt: { type: "string" },
      modeType: {
        type: "string",
        enum: ["text2video", "image2video", "mixed2video"],
      },
      duration: { type: "number", default: 8 },
      settings: {
        type: "object",
        properties: {
          aspectRatio: { type: "string", enum: ["16:9", "9:16", "1:1"], default: "16:9" },
          resolution: { type: "string", enum: ["720p", "1080p"], default: "720p" },
        },
      },
    },
    config: {
      generateTypes: ["text2video", "image2video", "mixed2video"],
    },
  };

  let meta = { ...baseMeta };
  meta.modelKey = custom.id;
  meta.modelVendor = meta.modelVendor || "custom";
  meta = applyDisplayName(meta, custom.displayName);
  delete meta.memberOnly;
  delete meta.vipOnly;
  delete meta.disabled;
  delete meta.offline;
  if (meta.config && typeof meta.config === "object") {
    meta.config = { ...meta.config };
    delete meta.config.memberOnly;
  }

  const tool = {
    ...(templateTool && typeof templateTool === "object" ? templateTool : {}),
    toolKey: custom.id,
    type: "video",
    defaultFlag: 0,
    name: custom.displayName,
    description: custom.description,
    metadata: stringifyMeta(meta),
  };
  delete tool.id;
  delete tool.uuid;
  delete tool.toolId;
  return tool;
}

export function injectCustomTools(payload) {
  if (!payload || typeof payload !== "object") return payload;
  const root = payload.data && typeof payload.data === "object" ? payload.data : payload;
  const tools = root.tools;
  if (!Array.isArray(tools)) return payload;

  const template = pickVideoTemplate(tools);
  const models = getCustomModels();
  const existing = new Set(
    tools.map((t) => {
      const meta = parseMeta(t);
      return meta?.modelKey || t.toolKey;
    }),
  );

  const extras = [];
  for (const custom of models) {
    if (existing.has(custom.id)) continue;
    extras.push(buildCustomTool(template, custom));
  }

  if (!extras.length) return payload;

  const nextTools = [...extras, ...tools];
  if (payload.data && payload.data.tools) {
    return { ...payload, data: { ...payload.data, tools: nextTools } };
  }
  return { ...payload, tools: nextTools };
}

const DEFAULT_ICON =
  "https://libtv-res.liblib.art/upload-images/70a305c50c704a778db114468830617b/43df57d720f983795db62c96952a44a86d1bc27a.png";

export function buildSupportVideoEntry(custom, template) {
  const icon = template?.icon || DEFAULT_ICON;
  return {
    modelKey: custom.id,
    modelName: custom.displayName,
    aliasName: custom.alias || (custom.provider === "vivix" ? "Vivix" : "FreeAI"),
    platform: ["web", "app", "pc"],
    description: custom.description,
    vip: false,
    studio: true,
    prefix: [],
    labels: ["自定义"],
    icon,
    estimatedTime: "3min",
  };
}

/** Canvas「全部模型」is 182. The built-in agent menu reads appSupportModels, id 355. */
export const SUPPORT_CATALOG_IDS = new Set(["182", "355"]);

export function isVideoModelCatalog(supportJson) {
  const video = supportJson?.video;
  return Array.isArray(video) && video.some((item) => item && typeof item.modelKey === "string");
}

export function payloadHasVideoCatalog(payload) {
  const link = payload?.data?.linkUrl;
  let parsed = null;
  if (typeof link === "string") {
    try {
      parsed = JSON.parse(link);
    } catch {
      return false;
    }
  } else if (link && typeof link === "object") {
    parsed = link;
  } else {
    return false;
  }
  return isVideoModelCatalog(parsed);
}

export function injectSupportModels(supportJson) {
  if (!supportJson || typeof supportJson !== "object") return supportJson;
  const video = Array.isArray(supportJson.video) ? [...supportJson.video] : [];
  const existing = new Set(video.map((v) => v?.modelKey).filter(Boolean));
  const template = video.find((v) => v?.icon) || video[0] || null;
  const extras = [];
  for (const custom of getCustomModels()) {
    if (existing.has(custom.id)) continue;
    extras.push(buildSupportVideoEntry(custom, template));
  }
  if (!extras.length) return supportJson;
  return { ...supportJson, video: [...extras, ...video] };
}

export function injectSupportModelsResponse(payload) {
  if (!payload || typeof payload !== "object") return payload;
  const data = payload.data;
  if (!data || typeof data !== "object") return payload;

  let link = data.linkUrl;
  let parsed = null;
  if (typeof link === "string") {
    try {
      parsed = JSON.parse(link);
    } catch {
      return payload;
    }
  } else if (link && typeof link === "object") {
    parsed = link;
  } else {
    return payload;
  }

  const next = injectSupportModels(parsed);
  return {
    ...payload,
    data: {
      ...data,
      linkUrl: typeof data.linkUrl === "string" ? JSON.stringify(next) : next,
    },
  };
}
