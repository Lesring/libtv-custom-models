import { env } from "../env.js";

async function vivixFetch(pathname, { method = "GET", body, headers = {} } = {}) {
  const url = `${env.vivix.baseUrl}${pathname}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${env.vivix.apiKey}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...headers,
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
    const msg = json?.message || json?.msg || text || `HTTP ${res.status}`;
    throw new Error(`Vivix ${method} ${pathname} failed: ${msg}`);
  }
  if (json && typeof json.code === "number" && json.code !== 0) {
    throw new Error(`Vivix error ${json.code}: ${json.message || json.msg || "unknown"}`);
  }
  return json;
}

async function uploadToVivix(sourceUrl, kind) {
  const endpoint =
    kind === "image"
      ? "/v1/files/images"
      : kind === "audio"
        ? "/v1/files/audios"
        : "/v1/files/videos";

  const upstream = await fetch(sourceUrl);
  if (!upstream.ok) {
    throw new Error(`下载参考素材失败 (${upstream.status}): ${sourceUrl}`);
  }
  const buf = Buffer.from(await upstream.arrayBuffer());
  const contentType =
    upstream.headers.get("content-type") ||
    (kind === "image" ? "image/png" : kind === "audio" ? "audio/mpeg" : "video/mp4");
  const ext = contentType.includes("jpeg")
    ? "jpg"
    : contentType.includes("webp")
      ? "webp"
      : contentType.includes("png")
        ? "png"
        : contentType.includes("mp3")
          ? "mp3"
          : contentType.includes("wav")
            ? "wav"
            : contentType.includes("webm")
              ? "webm"
              : kind === "image"
                ? "png"
                : kind === "audio"
                  ? "mp3"
                  : "mp4";

  const form = new FormData();
  form.append("file", new Blob([buf], { type: contentType }), `ref.${ext}`);

  const res = await fetch(`${env.vivix.baseUrl}${endpoint}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.vivix.apiKey}` },
    body: form,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.code !== 0 || !json.data?.url) {
    throw new Error(`Vivix 上传失败: ${json?.message || res.status}`);
  }
  return json.data.url;
}

export async function createVivixJob(job) {
  const duration = Math.max(5, Math.min(15, Number(job.duration) || 8));
  const payloadJob = {
    prompt: job.prompt || "Generate a video from the references.",
    duration,
    aspect_ratio: job.aspectRatio || "16:9",
    resolution: ["720p", "1080p", "1440p"].includes(job.resolution)
      ? job.resolution
      : "720p",
  };

  const images = job.imageUrls || [];
  const videos = job.videoUrls || [];
  const audios = job.audioUrls || [];

  // Prefer first/last frame when exactly 1–2 images and no other refs.
  if (images.length > 0 && videos.length === 0 && audios.length === 0) {
    if (images.length === 1) {
      payloadJob.first_frame_image = images[0];
    } else if (images.length === 2) {
      payloadJob.first_frame_image = images[0];
      payloadJob.last_frame_image = images[1];
    } else {
      payloadJob.ref_images = images.slice(0, 8).map((url) => ({ url }));
    }
  } else {
    if (images.length) payloadJob.ref_images = images.slice(0, 8).map((url) => ({ url }));
    if (videos.length) payloadJob.ref_videos = videos.slice(0, 4).map((url) => ({ url }));
    if (audios.length) payloadJob.ref_audios = audios.slice(0, 4).map((url) => ({ url }));
  }

  async function submit(bodyJob) {
    return vivixFetch("/v1/videos/jobs", {
      method: "POST",
      body: {
        model: env.vivix.model,
        jobs: [bodyJob],
      },
    });
  }

  let json;
  try {
    json = await submit(payloadJob);
  } catch (err) {
    // Re-upload references to Vivix CDN and retry once.
    const retry = { ...payloadJob };
    const rewrite = async (field, list, kind) => {
      if (!list?.length) return;
      const uploaded = [];
      for (const item of list) {
        const src = typeof item === "string" ? item : item.url;
        uploaded.push({ url: await uploadToVivix(src, kind) });
      }
      retry[field] = uploaded;
    };
    if (retry.first_frame_image) {
      retry.first_frame_image = await uploadToVivix(retry.first_frame_image, "image");
    }
    if (retry.last_frame_image) {
      retry.last_frame_image = await uploadToVivix(retry.last_frame_image, "image");
    }
    if (retry.ref_images) await rewrite("ref_images", retry.ref_images, "image");
    if (retry.ref_videos) await rewrite("ref_videos", retry.ref_videos, "video");
    if (retry.ref_audios) await rewrite("ref_audios", retry.ref_audios, "audio");

    console.warn("[vivix] first submit failed, retry after re-upload:", err.message);
    json = await submit(retry);
  }

  const jobId =
    json?.data?.results?.[0]?.job_id ||
    json?.data?.jobs?.[0]?.job_id ||
    json?.data?.job_id ||
    json?.data?.id ||
    json?.results?.[0]?.job_id ||
    json?.job_id;
  if (!jobId) {
    throw new Error(`Vivix 未返回 job_id: ${JSON.stringify(json)}`);
  }
  return { remoteId: String(jobId) };
}

export async function pollVivixJob(remoteId) {
  const json = await vivixFetch(`/v1/videos/jobs/${encodeURIComponent(remoteId)}`);
  const data =
    json?.data?.results?.[0] ||
    json?.data?.jobs?.[0] ||
    json?.data ||
    json?.results?.[0] ||
    json ||
    {};
  const status = String(data.status || data.state || "").toLowerCase();
  const videoUrl =
    data.video_url ||
    data.output_url ||
    data.result?.video_url ||
    data.videos?.[0]?.url ||
    data.outputs?.[0]?.url ||
    null;

  if (["succeeded", "success", "completed", "done"].includes(status)) {
    if (!videoUrl) throw new Error("Vivix 任务成功但没有 video_url");
    return { state: "success", progress: 100, videoUrl };
  }
  if (["failed", "error", "cancelled", "canceled", "timeout"].includes(status)) {
    return {
      state: "failed",
      progress: 100,
      error: data.error_message || data.message || data.failed_reason || status,
    };
  }
  const progress = Number(data.progress ?? data.progress_percent ?? 20);
  return {
    state: "running",
    progress: Number.isFinite(progress) ? progress : 20,
  };
}
