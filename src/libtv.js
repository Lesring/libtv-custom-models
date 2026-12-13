import { randomUUID } from "node:crypto";

/** LibTV generation status */
export const Status = {
  PENDING: 0,
  RUNNING: 1,
  SUCCESS: 2,
  FAILED: 3,
  TIMEOUT: 4,
  CANCELLED: 5,
};

export function okCreate(taskId) {
  return { code: 0, data: { taskId }, msg: "ok" };
}

export function failCreate(message, code = 1) {
  return { code, data: null, msg: String(message || "error") };
}

export function okProgress(progresses) {
  return { code: 0, data: { progresses }, msg: "ok" };
}

export function progressItem({
  taskId,
  status,
  progressPercent = 0,
  failedReason,
  result,
  taskResult,
}) {
  const item = {
    taskId,
    status,
    progressPercent: Math.max(0, Math.min(100, Number(progressPercent) || 0)),
  };
  if (failedReason) item.failedReason = failedReason;
  // LibTV canvas polls `taskResult` (not `result`) for completed outputs.
  // Many client paths do JSON.parse(taskResult), so it must be a string.
  const payload = taskResult ?? result;
  if (payload) {
    const asObject = typeof payload === "string" ? safeJsonParse(payload) || payload : payload;
    const asString = typeof payload === "string" ? payload : JSON.stringify(payload);
    item.taskResult = asString;
    item.result = asObject;
  }
  return item;
}

function safeJsonParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function successResult(videoUrl) {
  return {
    videos: [
      {
        videoUrl,
        previewPath: videoUrl,
        originalPath: videoUrl,
        storagePath: videoUrl,
        url: videoUrl,
      },
    ],
  };
}

export function successImageResult(imageUrl) {
  return {
    images: [
      {
        imageUrl,
        url: imageUrl,
        previewPath: imageUrl,
        originalPath: imageUrl,
        storagePath: imageUrl,
      },
    ],
  };
}

function pickMediaUrl(item) {
  if (typeof item === "string") return item.trim();
  if (!item || typeof item !== "object") return "";
  const candidates = [
    item.url,
    item.sourceUrl,
    item.imageUrl,
    item.videoUrl,
    item.audioUrl,
    item.originalUrl,
    item.originalPath,
    item.storagePath,
    item.fileUrl,
    item.src,
    item.path,
    item.previewPath,
    item.coverUrl,
    item.thumbnailUrl,
  ];
  let fallback = "";
  for (const c of candidates) {
    const s = String(c || "").trim();
    if (!s) continue;
    if (/^https?:\/\//iu.test(s)) return s;
    if (!fallback) fallback = s;
  }
  // Nested resource wrappers used by some canvas media payloads.
  if (item.resource && typeof item.resource === "object") {
    const nested = pickMediaUrl(item.resource);
    if (nested) return nested;
  }
  if (item.file && typeof item.file === "object") {
    const nested = pickMediaUrl(item.file);
    if (nested) return nested;
  }
  if (Array.isArray(item.items) && item.items[0]) {
    const nested = pickMediaUrl(item.items[0]);
    if (nested) return nested;
  }
  return fallback;
}

export function extractUrls(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    const url = pickMediaUrl(item);
    if (/^https?:\/\//iu.test(url)) out.push(url);
  }
  return out;
}

function extractMixedUrls(list, kind) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== "object") {
      if (kind === "image" && typeof item === "string" && /^https?:\/\//iu.test(item)) {
        out.push(item.trim());
      }
      continue;
    }
    const type = String(item.type || item.mediaType || item.kind || "").toLowerCase();
    const url = pickMediaUrl(item);
    if (!/^https?:\/\//iu.test(url)) continue;
    if (kind === "image" && (!type || /image|img|frame|photo/u.test(type))) out.push(url);
    else if (kind === "video" && /video|clip/u.test(type)) out.push(url);
    else if (kind === "audio" && /audio|sound|voice/u.test(type)) out.push(url);
    else if (kind === "image" && !type) out.push(url);
  }
  return out;
}

function uniqueUrls(urls) {
  const seen = new Set();
  const out = [];
  for (const u of urls) {
    if (!u || seen.has(u)) continue;
    seen.add(u);
    out.push(u);
  }
  return out;
}

export function pickAspectRatio(params = {}) {
  const settings = params.settings || params.advancedSettings || {};
  const raw =
    settings.aspectRatio ||
    settings.ratio ||
    params.aspectRatio ||
    params.ratio ||
    "16:9";
  const allowed = new Set(["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]);
  const value = String(raw).replace(/\s/gu, "");
  if (allowed.has(value)) return value;
  if (value === "16:9" || value.includes("16")) return "16:9";
  if (value.includes("9:16") || value === "9:16") return "9:16";
  return "16:9";
}

export function pickResolution(params = {}) {
  const settings = params.settings || {};
  const raw = String(settings.resolution || params.resolution || "720p").toLowerCase();
  if (raw.includes("1440") || raw.includes("2k")) return "1440p";
  if (raw.includes("1080") || raw.includes("1k")) return "1080p";
  return "720p";
}

export function pickDurationSeconds(params = {}, { min = 5, max = 15, fallback = 8 } = {}) {
  const candidates = [
    params.duration,
    params.settings?.duration,
    params.advancedSettings?.duration,
  ];
  for (const c of candidates) {
    const n = Number(c);
    if (Number.isFinite(n) && n > 0) {
      return Math.max(min, Math.min(max, Math.round(n)));
    }
  }
  return fallback;
}

export function parseProviderHint(prompt = "") {
  const text = String(prompt || "");
  const m = text.match(/^\s*\[(vivix|freeai|seedance|vivix-w1\.2)\]\s*/iu);
  if (!m) return { provider: null, prompt: text };
  const tag = m[1].toLowerCase();
  const provider =
    tag === "vivix" || tag.startsWith("vivix")
      ? "vivix"
      : tag === "freeai" || tag === "seedance"
        ? "freeai"
        : null;
  return { provider, prompt: text.slice(m[0].length) };
}

export function normalizeCreateBody(body = {}) {
  const params = body.params && typeof body.params === "object" ? body.params : {};
  const hint = parseProviderHint(params.prompt || body.prompt || "");
  // Canvas may put media on params.*, body.*, or only inside mixedList.
  const mixed = params.mixedList || params.mixed || body.mixedList || body.params?.mixedList || [];
  const imageList = uniqueUrls([
    ...extractUrls(
      params.imageList ||
        params.imageListV2 ||
        params.images ||
        body.imageList ||
        body.images,
    ),
    ...extractMixedUrls(mixed, "image"),
    ...extractUrls(params.referenceImages || params.refImages || params.frameImages),
    ...extractUrls(params.firstFrame ? [params.firstFrame] : []),
    ...extractUrls(params.lastFrame ? [params.lastFrame] : []),
  ]);
  const videoList = uniqueUrls([
    ...extractUrls(
      params.videoList || params.videoListV2 || params.videos || body.videoList || body.videos,
    ),
    ...extractMixedUrls(mixed, "video"),
  ]);
  const audioList = uniqueUrls([
    ...extractUrls(params.audioList || params.audios || body.audioList || body.audios),
    ...extractMixedUrls(mixed, "audio"),
  ]);

  return {
    requestId: body.requestId || randomUUID(),
    model: String(body.model || ""),
    providerField: String(body.provider || ""),
    taskType: String(body.taskType || "video"),
    prompt: hint.prompt,
    providerHint: hint.provider,
    imageUrls: imageList,
    videoUrls: videoList,
    audioUrls: audioList,
    aspectRatio: pickAspectRatio(params),
    resolution: pickResolution(params),
    duration: pickDurationSeconds(params),
    params,
    metadata: body.metadata || {},
    raw: body,
  };
}

export function newTaskId(prefix = "shim") {
  return `${prefix}_${randomUUID().replace(/-/gu, "").slice(0, 20)}`;
}
