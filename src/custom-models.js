/** Custom video models — loaded from models.json */

import { loadModelsConfig } from "./paths.js";

function normalizeModel(raw) {
  const id = String(raw.id || "").trim();
  const provider = String(raw.provider || "").trim().toLowerCase();
  const kind = String(raw.kind || "video").trim().toLowerCase() === "image" ? "image" : "video";
  if (!id || !provider) return null;
  return {
    id,
    kind,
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

export function resolveCustomModel(modelId) {
  const id = String(modelId || "");
  const hit = getCustomModels().find((m) => m.id === id);
  if (hit) return hit;
  if (id.startsWith("custom-vivix")) {
    return { id, kind: "video", provider: "vivix", upstreamModel: "", displayName: id, alias: "Vivix", description: "" };
  }
  if (id.startsWith("custom-freeai-image") || id.startsWith("custom-image")) {
    return { id, kind: "image", provider: "freeai", upstreamModel: "", displayName: id, alias: "FreeAI", description: "" };
  }
  if (id.startsWith("custom-freeai")) {
    return { id, kind: "video", provider: "freeai", upstreamModel: "", displayName: id, alias: "FreeAI", description: "" };
  }
  return null;
}

export function resolveCustomProvider(modelId) {
  return resolveCustomModel(modelId)?.provider || null;
}

export function modelsOfKind(kind) {
  return getCustomModels().filter((m) => m.kind === kind);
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

// Ordered by how well the schema matches what the image editor expects:
// config.settings must contain a text2image group and properties must carry
// prompt/ratio/resolution.
const PREFERRED_IMAGE_TEMPLATES = [
  "nebula-3",
  "lib-prism",
  "nebula",
  "qwen-image",
  "flux",
  "seedream",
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

function pickTypedTemplate(tools, type, preferred, acceptMeta) {
  if (!Array.isArray(tools)) return null;
  const matches = tools.filter((t) => {
    if (String(t.type || "").toLowerCase() !== type) return false;
    const key = String(t.toolKey || "");
    if (key.startsWith("custom-")) return false;
    const meta = parseMeta(t);
    if (String(meta?.modelKey || "").startsWith("custom-")) return false;
    return acceptMeta(meta);
  });
  if (!matches.length) return null;
  for (const prefer of preferred) {
    const hit = matches.find((t) => {
      const meta = parseMeta(t);
      const key = String(t.toolKey || meta?.modelKey || "");
      return key === prefer || key.includes(prefer);
    });
    if (hit) return hit;
  }
  const ranked = [...matches].sort((a, b) => {
    const am = JSON.stringify(a.metadata || "").length;
    const bm = JSON.stringify(b.metadata || "").length;
    return bm - am;
  });
  return ranked[0] || null;
}

function pickVideoTemplate(tools) {
  return pickTypedTemplate(tools, "video", PREFERRED_VIDEO_TEMPLATES, isGenerativeVideoMeta);
}

/**
 * A usable image template must expose a text2image settings group; otherwise the
 * generated custom entry cannot do text-to-image at all (the editor only renders
 * the setting groups listed in config.settings).
 */
function isGenerativeImageMeta(meta) {
  if (!meta || typeof meta !== "object") return false;
  const settings = meta.config?.settings;
  const keys = Array.isArray(settings) ? settings : settings && typeof settings === "object" ? Object.keys(settings) : [];
  return keys.includes("text2image");
}

function pickImageTemplate(tools) {
  const strict = pickTypedTemplate(tools, "image", PREFERRED_IMAGE_TEMPLATES, isGenerativeImageMeta);
  if (strict) return strict;
  return pickTypedTemplate(
    tools,
    "image",
    PREFERRED_IMAGE_TEMPLATES,
    (meta) => Boolean(meta && typeof meta === "object" && meta.properties && meta.config),
  );
}

function applyDisplayName(meta, displayName) {
  const next = { ...meta };
  // Keep the clone as close to the official entry as possible: only touch the
  // keys the template already uses.
  if ("modelName" in next || !("name" in next)) next.modelName = displayName;
  if ("name" in next) next.name = displayName;
  if ("title" in next) next.title = displayName;
  if ("label" in next) next.label = displayName;
  if ("displayName" in next) next.displayName = displayName;
  if ("showName" in next) next.showName = displayName;
  if (next.nameI18n && typeof next.nameI18n === "object") {
    next.nameI18n = { ...next.nameI18n, zh: displayName, en: displayName, "zh-CN": displayName };
  }
  if (next.i18n && typeof next.i18n === "object") {
    next.i18n = { ...next.i18n, name: displayName };
  }
  return next;
}

function fallbackMeta(custom) {
  if (custom.kind === "image") {
    return {
      modelKey: custom.id,
      modelVendor: "custom",
      modelName: custom.displayName,
      generateTypes: ["text2image", "image2image"],
      properties: {
        prompt: { type: "string" },
        modeType: { type: "string", enum: ["text2image", "image2image"] },
        settings: {
          type: "object",
          properties: {
            aspectRatio: { type: "string", enum: ["1:1", "16:9", "9:16", "4:3", "3:4"], default: "1:1" },
            resolution: { type: "string", enum: ["1K", "2K", "4K"], default: "2K" },
          },
        },
      },
      config: { generateTypes: ["text2image", "image2image"] },
    };
  }
  return {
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
}

function ratioProp() {
  return {
    component: "singleButton",
    default: "16:9",
    displayNameI18nKey: "schema:ratio",
    enum: ["16:9", "9:16", "1:1", "4:3", "3:4"].map((v) => ({ displayName: v, value: v })),
  };
}

function resolutionProp(kind) {
  const values = kind === "image" ? ["1K", "2K", "4K"] : ["480p", "720p", "1080p"];
  return {
    component: "singleButton",
    default: values[0],
    displayNameI18nKey: "schema:clarity",
    enum: values.map((v) => ({ displayName: v.toUpperCase(), value: v })),
  };
}

/**
 * The editor renders only the setting groups listed in `config.settings`, and
 * derives text-to-image / text-to-video from that group. Official templates are
 * inconsistent (some list settings as an array, some only cover image2image /
 * image2video), so normalise the custom entry to always support the text mode.
 */
function normalizeGenerativeMeta(meta, kind) {
  const modeKey = kind === "image" ? "text2image" : "text2video";
  const otherKey = kind === "image" ? "image2image" : "image2video";

  // If the cloned template is already usable for the text mode, leave it
  // byte-identical to the official model. Any extra rewriting here has broken
  // the editor's view builder before (silently non-selectable entries).
  const settings0 = meta.config && typeof meta.config === "object" ? meta.config.settings : null;
  const props0 = meta.properties && typeof meta.properties === "object" ? meta.properties : {};
  const hasTextGroup =
    settings0 &&
    typeof settings0 === "object" &&
    !Array.isArray(settings0) &&
    Array.isArray(settings0[modeKey]) &&
    settings0[modeKey].length > 0;
  if (hasTextGroup && props0.prompt && props0.ratio) return meta;

  const next = { ...meta };
  const properties = next.properties && typeof next.properties === "object" ? { ...next.properties } : {};

  if (!properties.prompt || typeof properties.prompt !== "object") {
    properties.prompt = { maxLength: 4000 };
  }
  if (!properties.ratio) properties.ratio = ratioProp();
  if (!properties.resolution) properties.resolution = resolutionProp(kind);
  if (kind === "video" && !properties.duration) {
    properties.duration = {
      component: "slider",
      default: 8,
      min: 4,
      max: 15,
      step: 1,
      displayNameI18nKey: "schema:videoDuration",
    };
  }

  const available = Object.keys(properties);
  const settingsKeys = ["prompt", "ratio", "resolution"].filter((k) => available.includes(k));
  if (kind === "video" && available.includes("duration")) settingsKeys.push("duration");

  const existing = next.config && typeof next.config === "object" ? { ...next.config } : {};
  const priorSettings =
    existing.settings && typeof existing.settings === "object" && !Array.isArray(existing.settings)
      ? existing.settings
      : {};
  const carried = [...(priorSettings[modeKey] || []), ...(priorSettings[otherKey] || [])].filter((k) =>
    available.includes(k),
  );

  existing.settings = {
    ...priorSettings,
    [modeKey]: [...new Set([...settingsKeys, ...carried])],
    [otherKey]: [...new Set([...settingsKeys, ...carried])],
  };
  next.config = existing;
  next.properties = properties;

  // generateTypes is an unrelated checkpoint descriptor on some templates.
  if (next.generateTypes && typeof next.generateTypes !== "object") delete next.generateTypes;

  if (kind === "video" && properties.modeType && typeof properties.modeType === "object") {
    const items = properties.modeType.items && typeof properties.modeType.items === "object" ? { ...properties.modeType.items } : {};
    if (!items.text2video) items.text2video = [0, 0];
    properties.modeType = { ...properties.modeType, items };
    next.properties = properties;
  }

  return next;
}

export function buildCustomTool(templateTool, custom) {
  const baseMeta = parseMeta(templateTool) || fallbackMeta(custom);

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
  meta = normalizeGenerativeMeta(meta, custom.kind === "image" ? "image" : "video");

  const tool = {
    ...(templateTool && typeof templateTool === "object" ? templateTool : {}),
    toolKey: custom.id,
    type: custom.kind === "image" ? "image" : "video",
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

  const videoTemplate = pickVideoTemplate(tools);
  const imageTemplate = pickImageTemplate(tools);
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
    const template = custom.kind === "image" ? imageTemplate : videoTemplate;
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

export function buildSupportEntry(custom, template) {
  // Clone the official entry so every field the picker relies on is present,
  // then override only identity/description.
  const base = template && typeof template === "object" ? JSON.parse(JSON.stringify(template)) : {};
  const entry = {
    ...base,
    modelKey: custom.id,
    modelName: custom.displayName,
    description: custom.description || base.description || "",
  };
  entry.icon = base.icon || DEFAULT_ICON;
  if (!Array.isArray(entry.prefix)) entry.prefix = [];
  entry.vip = false;
  if (!entry.estimatedTime) entry.estimatedTime = custom.kind === "image" ? "30s" : "3min";
  if (!entry.aliasName) entry.aliasName = custom.alias || (custom.provider === "vivix" ? "Vivix" : "FreeAI");
  delete entry.memberOnly;
  delete entry.vipOnly;
  delete entry.disable;
  delete entry.disabled;
  return entry;
}

export function buildSupportVideoEntry(custom, template) {
  return buildSupportEntry(custom, template);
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

function injectSupportList(list, kind) {
  const items = Array.isArray(list) ? list : [];
  const existing = new Set(items.map((v) => v?.modelKey).filter(Boolean));
  const template = items.find((v) => v?.icon) || items[0] || null;
  const extras = [];
  for (const custom of modelsOfKind(kind)) {
    if (existing.has(custom.id)) continue;
    extras.push(buildSupportEntry(custom, template));
  }
  if (!extras.length) return list;
  return [...extras, ...items];
}

export function injectSupportModels(supportJson) {
  if (!supportJson || typeof supportJson !== "object") return supportJson;
  const video = injectSupportList(supportJson.video, "video");
  const hasImage = Array.isArray(supportJson.image) || modelsOfKind("image").length > 0;
  const image = hasImage ? injectSupportList(supportJson.image, "image") : supportJson.image;
  if (video === supportJson.video && image === supportJson.image) return supportJson;
  return { ...supportJson, video, ...(hasImage ? { image } : {}) };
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
