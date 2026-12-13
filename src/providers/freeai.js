import { env } from "../env.js";

async function freeaiFetch(pathname, { method = "GET", body } = {}) {
  const url = `${env.freeai.baseUrl}${pathname}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${env.freeai.apiKey}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const msg =
      json?.error?.message ||
      json?.message ||
      json?.msg ||
      json?.detail ||
      text ||
      `HTTP ${res.status}`;
    throw new Error(`FreeAI ${method} ${pathname} failed: ${msg}`);
  }
  return json;
}

function snapDuration(seconds) {
  const n = Number(seconds) || 15;
  if (n <= 7) return "5";
  if (n <= 12) return "10";
  return "15";
}

function pickMode(imageCount) {
  if (imageCount <= 0) return "text-to-video";
  if (imageCount === 1) return "first-frame";
  if (imageCount === 2) return "first-last";
  return "reference";
}

function pickImageMode(imageCount) {
  if (imageCount <= 0) return "text-to-image";
  if (imageCount === 1) return "image-edit";
  return "multi-reference";
}

function imageResolution(raw) {
  const value = String(raw || "").toLowerCase();
  if (value.includes("4k") || value.includes("2160") || value.includes("1440")) return "4K";
  if (value.includes("2k") || value.includes("1080")) return "2K";
  if (value.includes("1k") || value.includes("720") || value.includes("512")) return "1K";
  return "2K";
}

export function extractMediaUrl(data) {
  if (!data || typeof data !== "object") return null;
  return (
    data.output_url ||
    data.result_url ||
    data.url ||
    data.image_url ||
    data.video_url ||
    data.result?.output_url ||
    data.result?.url ||
    data.result?.image_url ||
    data.result?.video_url ||
    data.images?.[0]?.url ||
    data.images?.[0]?.image_url ||
    data.data?.[0]?.url ||
    data.videos?.[0]?.url ||
    null
  );
}

export async function createFreeaiJob(job, options = {}) {
  const kind = options.kind === "image" ? "image" : "video";
  const upstreamModel =
    options.upstreamModel ||
    (kind === "image" ? env.freeai.imageModel : env.freeai.model);
  const images = (job.imageUrls || []).slice(0, kind === "image" ? 8 : 9);
  const aspectRatio = job.aspectRatio || (kind === "image" ? "1:1" : "16:9");

  const body =
    kind === "image"
      ? {
          model: upstreamModel,
          prompt: job.prompt || "生成图片",
          params: {
            mode: pickImageMode(images.length),
            aspect_ratio: aspectRatio,
            resolution: imageResolution(job.resolution),
            ...(images.length ? { images } : {}),
          },
        }
      : {
          model: upstreamModel,
          prompt: job.prompt || "根据参考素材生成视频",
          params: {
            mode: pickMode(images.length),
            duration: snapDuration(job.duration),
            aspect_ratio: aspectRatio,
            resolution: "720p",
            ...(images.length ? { images } : {}),
          },
        };

  const json = await freeaiFetch("/v1/media/generate", {
    method: "POST",
    body,
  });

  const taskId =
    json?.task_id ||
    json?.id ||
    json?.data?.task_id ||
    json?.data?.id;
  const immediateUrl = extractMediaUrl(json?.data) || extractMediaUrl(json);
  if (!taskId && immediateUrl) return { remoteId: null, immediateUrl };
  if (!taskId) {
    throw new Error(`FreeAI 未返回 task_id: ${JSON.stringify(json)}`);
  }
  return { remoteId: String(taskId), immediateUrl: immediateUrl || null };
}

export async function pollFreeaiJob(remoteId) {
  const json = await freeaiFetch(`/v1/tasks/${encodeURIComponent(remoteId)}`);
  const data = json?.data && typeof json.data === "object" ? { ...json, ...json.data } : json;
  const status = String(data.status || data.state || "").toLowerCase();
  const isFinal = data.is_final === true;
  const videoUrl = extractMediaUrl(data);

  if (status === "completed" || status === "success" || (isFinal && videoUrl)) {
    if (!videoUrl) {
      return {
        state: "failed",
        progress: 100,
        error: "FreeAI 任务完成但没有输出地址",
      };
    }
    return { state: "success", progress: 100, videoUrl };
  }

  if (status === "failed" || status === "error" || (isFinal && !videoUrl)) {
    return {
      state: "failed",
      progress: 100,
      error: data.error || data.error_message || data.message || status || "failed",
    };
  }

  let progress = Number(data.progress);
  if (!Number.isFinite(progress)) {
    progress = status === "processing" ? 45 : 15;
  }
  return { state: "running", progress };
}
