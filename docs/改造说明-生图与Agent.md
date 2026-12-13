# 改造说明：自定义生图与 Agent 模型

本项目最初只接管自定义视频模型。这一版把范围扩到**生图**，并让内置 **Agent** 的模型请求走本地。

## 为什么改

Agent 的对话在 App 里已经支持 BYOK（设置 → 模型 → 自定义提供商），但那只覆盖大模型 token。实测内核日志里仍然是：

```text
[CompileAgent] ... modelConfig={"model_provider":"tokengateway","model_name":"qwen3.8-omni-flash",...}
[client-billing] settled ... component=desktop-remote-operation
[CallTool] resp server=libtv tool=image_generate
```

也就是说 Agent 理解需求用平台模型，**真正生图/生视频时也调平台模型**，两处都按平台计费。只在 App 里填 BYOK 挡不住后半段。

## 生图

### 数据

`models.json` 增加了 `kind` 字段：

```json
{ "id": "custom-freeai-image", "kind": "image", "provider": "freeai",
  "displayName": "FreeAI 生图（自定义）", "upstreamModel": "gpt-image-2" }
```

`custom-models.js` 用 `modelsOfKind(kind)` 分开注入，`tool_spec` 里生图工具取 image 模板，视频工具取 video 模板。

### 注入点

- `tool_spec`：`injectCustomTools` 按 `kind` 选模板，`tool.type` 写 `image` / `video`
- 远端配置 `182` / `355`：`injectSupportModels` 同时处理 `video` 和 `image` 两个数组
- 客户端硬注入：`patch-client-inject.mjs` 的运行时按 `kind` 注入到 `imageModels` / `videoModels`，并用 `__cvShimDetectKind` 判断当前目录是哪一类

### 请求

`POST /api/task/generation/create`：

1. `resolveCustomModel(model)` 命中自定义项 → 走本地
2. 未命中但 `FORCE_CUSTOM_ALL=1` → 换成 `FORCE_IMAGE_MODEL` / `FORCE_VIDEO_MODEL`
3. 都没有 → 原样代理 `https://api.liblib.tv`

`providers/freeai.js` 的 `createFreeaiJob(job, { kind })`：

| 类型 | mode | 参数 |
|------|------|------|
| image | `text-to-image` / `image-edit` / `multi-reference` | `aspect_ratio`、`resolution`（1K/2K/4K） |
| video | `text-to-video` / `first-frame` / `first-last` / `reference` | `duration`、`aspect_ratio`、`resolution` |

上游可能同步返回结果（`is_final: true` + `output_url`），此时 `remoteId` 为空、任务直接置为成功，进度接口返回 `images[]`。

积分试算在 `FORCE_CUSTOM_ALL=1` 时对所有模型返回 0。

## Agent

`scripts/patch-agent.mjs`：

1. 改 `resources/canda/config/kernel*.json`：`llm.gateway_protocol = openai_compatible`，`llm.base_url = http://127.0.0.1:18787/v1`，`llm.api_key = local-shim`，`agents[].model = AGENT_MODEL`
2. 在 `model_registry.yaml` 补一条 `context_window_size`，否则内核拿不到窗口大小会 fail-fast
3. 重算 `manifest.json` 里对应文件的 `sha256` 和 `size`

第 3 步不能省。内核启动时会校验 bundle，哈希对不上会直接退出（日志里表现为 `kernelReady:false`、进程停在启动阶段）。

shim 侧：

- `POST /v1/chat/completions` 透传到 `AGENT_BASE_URL`
- 强制把 `model` 换成 `AGENT_MODEL`
- `GET /v1/models` 返回单个模型，方便上游做模型探测

`一键还原` 会调用 `patch-agent.mjs --undo`，从 `.pre-agent.bak` 恢复。

## 已知取舍

- `FORCE_CUSTOM_ALL=1` 会把官方模型也换掉，画质/风格和原模型不同。只想覆盖 Agent 的话，可以把它设成 `0`，只在 Agent 里手动选自定义模型
- 内核配置被改写后，再在 App 里切换 BYOK 会被本地 patch 覆盖。两者选一个
- LibTV 更新会重置 `resources/canda`，需要重跑 `一键启用`
