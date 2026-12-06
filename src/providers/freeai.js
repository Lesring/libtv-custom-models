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

export async function createFreeaiJob(job) {
  const images = (job.imageUrls || []).slice(0, 9);
  const mode = pickMode(images.length);
  const duration = snapDuration(job.duration);
  const aspectRatio = job.aspectRatio || "16:9";

  // Unified media generate entry (params envelope).
  const body = {
    model: env.freeai.model,
    prompt: job.prompt || "根据参考素材生成视频",
    params: {
      mode,
      duration,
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
  if (!taskId) {
    throw new Error(`FreeAI 未返回 task_id: ${JSON.stringify(json)}`);
  }
  return { remoteId: String(taskId) };
}

export async function pollFreeaiJob(remoteId) {
  const json = await freeaiFetch(`/v1/tasks/${encodeURIComponent(remoteId)}`);
  const data = json?.data && typeof json.data === "object" ? { ...json, ...json.data } : json;
  const status = String(data.status || data.state || "").toLowerCase();
  const isFinal = data.is_final === true;
  const videoUrl =
    data.output_url ||
    data.result_url ||
    data.result?.output_url ||
    data.result?.url ||
    data.result?.video_url ||
    data.videos?.[0]?.url ||
    null;

  if (status === "completed" || status === "success" || (isFinal && videoUrl)) {
    if (!videoUrl) {
      return {
        state: "failed",
        progress: 100,
        error: "FreeAI 任务完成但没有 output_url",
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
