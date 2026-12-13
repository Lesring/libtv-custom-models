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

### 模板选择（曾导致「用不了」）

`config.settings` 决定编辑器渲染哪些设置组，也决定这个条目能否文生图。官方模板并不统一：

| 模板 | `config.settings` | 结果 |
|------|-------------------|------|
| `nebula-3` / `lib-prism` | `{text2image:[...], image2image:[...]}` | 可文生图 |
| `doubao-seedream-5-5` | `["quality","ratio","background"]`（数组） | 无 text2image |

早期版本挑模板只看「metadata 最长」，结果选中了数组型模板，自定义生图条目只有 `image2image`，没有文生图入口。现在：

- `pickImageTemplate` 只接受 `config.settings` 里含 `text2image` 的模板
- `normalizeGenerativeMeta` 无条件补齐 `config.settings.text2image` / `image2image`，并补 `prompt` / `ratio` / `resolution` 属性

### 注入点

- `tool_spec`：`injectCustomTools` 按 `kind` 选模板，`tool.type` 写 `image` / `video`
- 远端配置 `182` / `355`：`injectSupportModels` 同时处理 `video` 和 `image` 两个数组
- 客户端硬注入：`patch-client-inject.mjs`

### 客户端注入的正确姿势

LibTV 的全局 store 是：

```js
rawSchema = {text, image, video, audio}
schema = c(rawSchema, restrictedExperiencePolicy)   // 策略过滤
support = p(rawSupport, restrictedExperiencePolicy) // 策略过滤
support = g(support)                                // 后处理
```

只 wrap 入参不够：策略过滤会把不认识的 `modelKey` 丢掉。正确做法是**在过滤之后再注入**：

```js
target.schema  = __cvShimInjectSchema(c(target.rawSchema, policy))
target.support = __cvShimInjectSupport(g(target.support))
```

另外这些 patch 不能用写死的变量名。1.0.10 的实际代码是 `var i;...let r=(i=e.supportModels,...`，而旧脚本匹配的是 `let n=`，于是 `0d67pl1lpnghk.js` 这个真正生效的块完全没被改过——模型列表里自然不会出现自定义项。现在一律用标识符捕获的正则。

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

### 结论：不要改内核

最早的方案是把 `kernel*.json` 的 `llm.gateway_protocol` 改成 `openai_compatible`、`base_url` 指向本机 shim。内核能启动，但一创建账号上下文就失败：

```text
activate account execution context: normalize desktop config:
desktop remote services: vfs.base_url requires the same HTTPS gateway origin and /vfs path
```

内核里有几条强校验（二进制字符串可见）：

- `desktop remote services: %s must use https`
- `desktop remote services: %s requires token_gateway protocol`
- `desktop remote services: vfs.base_url requires the same HTTPS gateway origin and /vfs path`
- `desktop remote services: metrics requires the same HTTPS gateway origin and metrics path`

也就是 `llm.gateway_protocol = openai_compatible` 时，`vfs`、`metrics` 等服务必须和 LLM 网关同源、且走 HTTPS。本地 http shim 不满足，内核直接拒绝。改内核这条路因此废弃，`patch-agent.mjs` 默认不执行。

### 应该怎么做

Agent 的大模型走 App 自带 BYOK：设置 → 模型 → 自定义提供商，填 Base URL / API Key / Model ID。App 会通过 `libtv:settings:set-active-agent-model` 同步到内核，日志里是：

```text
已同步 Agent 主推理来源到 Canda Kernel
{"mode":"openai_compatible","providerId":"custom_xxx","modelId":"deepseek-flash"}
```

这条通道是支持的，不消耗平台 token。

### 仍然会扣积分的部分

Agent 调用**服务端**远程 MCP 的生成工具时（`server=libtv tool=image_generate`），执行发生在 LibTV 服务器，客户端拦截不到，按平台模型计费。客户端侧的 `run_node` / `create_image_node` 走画布创建接口，会被 shim 的 `FORCE_CUSTOM_ALL` 接管。

判断方式：看 `logs/shim.out.log` 有没有 `[custom-create]`。有就是走的你的接口，没有就是服务端生成。

## 已知取舍

- `FORCE_CUSTOM_ALL=1` 会把官方模型也换掉，画质/风格和原模型不同。只想覆盖 Agent 的话，可以把它设成 `0`，只在 Agent 里手动选自定义模型
- 内核配置被改写后，再在 App 里切换 BYOK 会被本地 patch 覆盖。两者选一个
- LibTV 更新会重置 `resources/canda`，需要重跑 `一键启用`
