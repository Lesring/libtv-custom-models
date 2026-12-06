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
}) {
  const item = {
    taskId,
    status,
    progressPercent: Math.max(0, Math.min(100, Number(progressPercent) || 0)),
  };
  if (failedReason) item.failedReason = failedReason;
  if (result) item.result = result;
  return item;
}

export function successResult(videoUrl) {
  return {
    videos: [
      {
        videoUrl,
        previewPath: videoUrl,
      },
    ],
  };
}

export function extractUrls(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      if (typeof item === "string") return item.trim();
      if (item && typeof item === "object") {
        return String(item.url || item.videoUrl || item.imageUrl || "").trim();
      }
      return "";
    })
    .filter((url) => /^https?:\/\//iu.test(url));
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
  const imageList = extractUrls(params.imageList || params.imageListV2 || params.images);
  const videoList = extractUrls(params.videoList || params.videoListV2 || params.videos);
  const audioList = extractUrls(params.audioList || params.audios);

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
