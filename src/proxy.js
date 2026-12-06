const UPSTREAM = "https://api.liblib.tv";

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);

export async function proxyToLibtv(req, res, { pathWithQuery, bodyBuffer } = {}) {
  const url = new URL(pathWithQuery || req.url || "/", UPSTREAM);
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (!k || HOP_BY_HOP.has(k.toLowerCase())) continue;
    if (v === undefined) continue;
    headers[k] = v;
  }

  const method = req.method || "GET";
  const init = { method, headers };
  if (method !== "GET" && method !== "HEAD") {
    init.body = bodyBuffer ?? null;
  }

  const upstream = await fetch(url, init);
  const buf = Buffer.from(await upstream.arrayBuffer());

  const outHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  };
  const ct = upstream.headers.get("content-type");
  if (ct) outHeaders["Content-Type"] = ct;

  res.writeHead(upstream.status, outHeaders);
  res.end(buf);
  return { status: upstream.status, body: buf };
}

export async function fetchLibtvJson(pathWithQuery, reqHeaders = {}) {
  const url = new URL(pathWithQuery, UPSTREAM);
  const headers = { ...reqHeaders };
  delete headers.host;
  delete headers["content-length"];
  const upstream = await fetch(url, { method: "GET", headers });
  const text = await upstream.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: upstream.status, json, text };
}
