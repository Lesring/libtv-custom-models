import http from "node:http";
import { env, assertProviderKeys } from "./env.js";
import {
  Status,
  failCreate,
  normalizeCreateBody,
  newTaskId,
  okCreate,
  okProgress,
  progressItem,
  successResult,
} from "./libtv.js";
import { createVivixJob, pollVivixJob } from "./providers/vivix.js";
import { createFreeaiJob, pollFreeaiJob } from "./providers/freeai.js";
import {
  getCustomModels,
  injectCustomTools,
  injectSupportModelsResponse,
  payloadHasVideoCatalog,
  resolveCustomProvider,
  SUPPORT_CATALOG_IDS,
} from "./custom-models.js";
import { fetchLibtvJson, proxyToLibtv } from "./proxy.js";

const SUPPORT_MODELS_UPSTREAMS = [
  "https://www.liblib.tv/api/www/landing-activities/getById",
  "https://api2.liblib.art/api/www/landing-activities/getById",
];

/** @type {Map<string, any>} */
const tasks = new Map();

async function readRaw(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function parseJsonBuffer(buf) {
  if (!buf?.length) return {};
  return JSON.parse(buf.toString("utf8"));
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  });
  res.end(body);
}

function forwardHeaders(req) {
  const headers = {};
  for (const key of ["token", "authorization", "cookie", "x-language", "user-agent", "accept"]) {
    if (req.headers[key]) headers[key] = req.headers[key];
  }
  return headers;
}

function chooseProvider(job) {
  const fromModel = resolveCustomProvider(job.model);
  if (fromModel) return fromModel;
  if (job.providerHint === "vivix" || job.providerHint === "freeai") return job.providerHint;
  return null;
}

async function handleCreateCustom(body) {
  const job = normalizeCreateBody(body);
  const provider = chooseProvider(job);
  if (!provider) {
    return failCreate(`未知自定义模型: ${job.model}`);
  }
  assertProviderKeys(provider);

  const taskId = newTaskId(provider === "vivix" ? "vivix" : "freeai");
  const record = {
    taskId,
    provider,
    model: job.model,
    status: Status.PENDING,
    progressPercent: 1,
    createdAt: Date.now(),
    prompt: job.prompt,
    imageUrls: job.imageUrls,
    videoUrls: job.videoUrls,
    audioUrls: job.audioUrls,
    remoteId: null,
    videoUrl: null,
    failedReason: null,
  };
  tasks.set(taskId, record);

  const mediaDebug = {
    imageList: Array.isArray(job.params?.imageList) ? job.params.imageList.length : 0,
    mixedList: Array.isArray(job.params?.mixedList) ? job.params.mixedList.length : 0,
    videoList: Array.isArray(job.params?.videoList) ? job.params.videoList.length : 0,
    audioList: Array.isArray(job.params?.audioList) ? job.params.audioList.length : 0,
    parsedImages: job.imageUrls.length,
    parsedVideos: job.videoUrls.length,
    parsedAudios: job.audioUrls.length,
    sampleImage: job.imageUrls[0] || null,
    modeType: job.params?.modeType || null,
  };
  console.log(
    `[custom-create] ${taskId} model=${job.model} provider=${provider} images=${job.imageUrls.length}`,
    JSON.stringify(mediaDebug),
  );
  if (!job.imageUrls.length && (mediaDebug.imageList > 0 || mediaDebug.mixedList > 0)) {
    try {
      const rawMedia = {
        imageList: job.params?.imageList?.[0] ?? null,
        mixedList: job.params?.mixedList?.[0] ?? null,
      };
      console.warn(`[custom-create] media present but no http url parsed: ${JSON.stringify(rawMedia).slice(0, 1200)}`);
    } catch {
      /* ignore */
    }
  }

  (async () => {
    try {
      record.status = Status.RUNNING;
      record.progressPercent = 5;
      const created =
        provider === "vivix" ? await createVivixJob(job) : await createFreeaiJob(job);
      record.remoteId = created.remoteId;
      record.progressPercent = 10;
      console.log(`[upstream] ${taskId} -> ${provider}:${created.remoteId}`);
    } catch (err) {
      record.status = Status.FAILED;
      record.progressPercent = 100;
      record.failedReason = err.message || String(err);
      console.error(`[create-fail] ${taskId}`, err);
    }
  })();

  return okCreate(taskId);
}

async function refreshTask(record) {
  if (!record.remoteId) {
    if (record.status === Status.FAILED) return record;
    record.status = Status.RUNNING;
    record.progressPercent = Math.max(record.progressPercent, 5);
    return record;
  }
  if ([Status.SUCCESS, Status.FAILED, Status.CANCELLED, Status.TIMEOUT].includes(record.status)) {
    return record;
  }

  try {
    const polled =
      record.provider === "vivix"
        ? await pollVivixJob(record.remoteId)
        : await pollFreeaiJob(record.remoteId);

    if (polled.state === "success") {
      record.status = Status.SUCCESS;
      record.progressPercent = 100;
      record.videoUrl = polled.videoUrl;
    } else if (polled.state === "failed") {
      record.status = Status.FAILED;
      record.progressPercent = 100;
      record.failedReason = polled.error || "upstream failed";
    } else {
      record.status = Status.RUNNING;
      record.progressPercent = Math.max(record.progressPercent, polled.progress || 20);
    }
  } catch (err) {
    console.error(`[poll-fail] ${record.taskId}`, err.message);
    record.status = Status.RUNNING;
  }
  return record;
}

async function handleProgressLocal(body) {
  const taskIds = Array.isArray(body.taskIds)
    ? body.taskIds.map(String)
    : body.taskId
      ? [String(body.taskId)]
      : [];

  const progresses = [];
  for (const taskId of taskIds) {
    const record = tasks.get(taskId);
    if (!record) {
      progresses.push(
        progressItem({
          taskId,
          status: Status.FAILED,
          progressPercent: 100,
          failedReason: "unknown custom taskId (shim restarted?)",
        }),
      );
      continue;
    }
    await refreshTask(record);
    progresses.push(
      progressItem({
        taskId: record.taskId,
        status: record.status,
        progressPercent: record.progressPercent,
        failedReason: record.failedReason || undefined,
        result: record.videoUrl ? successResult(record.videoUrl) : undefined,
      }),
    );
  }
  return okProgress(progresses);
}

function handleStopLocal(body) {
  const taskIds = Array.isArray(body.taskIds) ? body.taskIds.map(String) : [];
  const results = taskIds.map((taskId) => {
    const record = tasks.get(taskId);
    if (record && ![Status.SUCCESS, Status.FAILED].includes(record.status)) {
      record.status = Status.CANCELLED;
      record.progressPercent = 100;
      record.failedReason = "cancelled";
    }
    return { taskId, success: true };
  });
  return { code: 0, data: { results }, msg: "ok" };
}

function isCustomTaskId(taskId) {
  return tasks.has(String(taskId)) || /^(vivix|freeai)_/u.test(String(taskId));
}

async function handleToolSpec(req, res, pathWithQuery) {
  const { status, json, text } = await fetchLibtvJson(pathWithQuery, forwardHeaders(req));
  if (!json) {
    res.writeHead(status || 502, {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
    });
    res.end(text || '{"code":1,"msg":"tool_spec upstream failed"}');
    return;
  }
  const injected = injectCustomTools(json);
  const count = injected?.data?.tools?.length ?? injected?.tools?.length ?? 0;
  console.log(`[tool_spec] injected custom models, tools=${count}`);
  sendJson(res, 200, injected);
}

async function handleSupportModels(req, res, id) {
  const headers = forwardHeaders(req);
  let json = null;
  let lastErr = null;
  for (const base of SUPPORT_MODELS_UPSTREAMS) {
    try {
      const url = `${base}?id=${encodeURIComponent(id)}`;
      const upstream = await fetch(url, { method: "GET", headers });
      const text = await upstream.text();
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      if (json?.code === 0) break;
      lastErr = `upstream ${upstream.status}`;
    } catch (err) {
      lastErr = err.message;
    }
  }
  if (!json) {
    sendJson(res, 502, { code: 1, msg: `supportModels fetch failed: ${lastErr || "unknown"}` });
    return;
  }
  const catalogId = String(id);
  if (SUPPORT_CATALOG_IDS.has(catalogId) || payloadHasVideoCatalog(json)) {
    json = injectSupportModelsResponse(json);
    let videoCount = 0;
    try {
      const link = json?.data?.linkUrl;
      const parsed = typeof link === "string" ? JSON.parse(link) : link;
      videoCount = parsed?.video?.length || 0;
    } catch {
      /* ignore */
    }
    console.log(`[supportModels] id=${catalogId} injected, video=${videoCount}`);
  }
  sendJson(res, 200, json);
}

function powerZeroResponse(body) {
  // Be liberal: mirror common LibTV power calculator envelopes.
  return {
    code: 0,
    data: {
      power: 0,
      totalPower: 0,
      cost: 0,
      free: true,
      custom: true,
      model: body?.model,
      items: [],
    },
    msg: "ok",
  };
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") {
      sendJson(res, 204, {});
      return;
    }

    const url = new URL(req.url || "/", `http://${env.host}:${env.port}`);
    const path = url.pathname.replace(/\/+$/u, "") || "/";
    const pathWithQuery = url.pathname + url.search;

    if (req.method === "GET" && path === "/health") {
      sendJson(res, 200, {
        ok: true,
        mode: "catalog+selective-route",
        customModels: getCustomModels().map((m) => ({ id: m.id, provider: m.provider, name: m.displayName })),
        vivixConfigured: Boolean(env.vivix.apiKey),
        freeaiConfigured: Boolean(env.freeai.apiKey),
        tasks: tasks.size,
      });
      return;
    }

    // Model catalog — inject custom video models into LibTV tool_spec list.
    if (req.method === "GET" && path === "/api/tool_spec/list") {
      await handleToolSpec(req, res, pathWithQuery);
      return;
    }

    // 「全部模型」 dropdown list — remote config supportModels (id=182)
    if (
      req.method === "GET" &&
      (path === "/api/www/landing-activities/getById" ||
        path === "/landing-activities/getById")
    ) {
      const id = url.searchParams.get("id") || "182";
      await handleSupportModels(req, res, id);
      return;
    }

    const raw = ["POST", "PUT", "PATCH"].includes(req.method || "") ? await readRaw(req) : Buffer.alloc(0);
    let body = {};
    try {
      body = raw.length ? parseJsonBuffer(raw) : {};
    } catch {
      body = {};
    }

    if (req.method === "POST" && path === "/api/task/generation/create") {
      const provider = resolveCustomProvider(body.model) || chooseProvider(normalizeCreateBody(body));
      if (provider) {
        sendJson(res, 200, await handleCreateCustom(body));
        return;
      }
      console.log(`[proxy-create] official model=${body.model}`);
      await proxyToLibtv(req, res, { pathWithQuery, bodyBuffer: raw });
      return;
    }

    if (
      req.method === "POST" &&
      (path === "/api/task/generation/progress" ||
        path === "/api/task/generation/progress/batch")
    ) {
      const ids = Array.isArray(body.taskIds) ? body.taskIds.map(String) : [];
      const allCustom = ids.length > 0 && ids.every(isCustomTaskId);
      const anyCustom = ids.some(isCustomTaskId);
      if (allCustom) {
        sendJson(res, 200, await handleProgressLocal(body));
        return;
      }
      if (anyCustom) {
        // Mixed batch: answer local ones, proxy the rest and merge.
        const localIds = ids.filter(isCustomTaskId);
        const remoteIds = ids.filter((id) => !isCustomTaskId(id));
        const local = await handleProgressLocal({ taskIds: localIds });
        const upstream = await fetch("https://api.liblib.tv" + pathWithQuery, {
          method: "POST",
          headers: {
            ...forwardHeaders(req),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ ...body, taskIds: remoteIds }),
        });
        const remoteJson = await upstream.json().catch(() => ({ code: 1, data: { progresses: [] } }));
        const progresses = [
          ...(local.data?.progresses || []),
          ...(remoteJson.data?.progresses || []),
        ];
        sendJson(res, 200, { code: 0, data: { progresses }, msg: "ok" });
        return;
      }
      await proxyToLibtv(req, res, { pathWithQuery, bodyBuffer: raw });
      return;
    }

    if (
      req.method === "POST" &&
      (path === "/api/task/generation/stop/batch" || path === "/api/task/generation/stop")
    ) {
      const ids = Array.isArray(body.taskIds) ? body.taskIds.map(String) : [];
      if (ids.length && ids.every(isCustomTaskId)) {
        sendJson(res, 200, handleStopLocal(body));
        return;
      }
      await proxyToLibtv(req, res, { pathWithQuery, bodyBuffer: raw });
      return;
    }

    if (
      req.method === "POST" &&
      (path === "/api/task/generation/power/calculator" ||
        path === "/api/task/generation/power/calculator/batch")
    ) {
      const models = [];
      if (body.model) models.push(body.model);
      if (Array.isArray(body.items)) {
        for (const item of body.items) if (item?.model) models.push(item.model);
      }
      if (models.length && models.every((m) => resolveCustomProvider(m))) {
        sendJson(res, 200, powerZeroResponse(body));
        return;
      }
      await proxyToLibtv(req, res, { pathWithQuery, bodyBuffer: raw });
      return;
    }

    sendJson(res, 404, { code: 404, msg: `shim has no route ${req.method} ${path}` });
  } catch (err) {
    console.error("[server]", err);
    sendJson(res, 200, failCreate(err.message || String(err)));
  }
});

server.listen(env.port, env.host, () => {
  console.log(`LibTV custom video shim on http://${env.host}:${env.port}`);
  console.log(`  custom models:`);
  for (const m of getCustomModels()) {
    console.log(`    - ${m.id} → ${m.provider} (${m.displayName})`);
  }
  console.log(`  vivix key: ${env.vivix.apiKey ? "set" : "MISSING"}`);
  console.log(`  freeai key: ${env.freeai.apiKey ? "set" : "MISSING"}`);
});
