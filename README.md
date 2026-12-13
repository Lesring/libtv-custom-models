# LibTV Custom Models

给 [LibTV Desktop](https://www.liblib.tv) 一键接入**自定义生图 / 生视频模型**，并让内置 Agent 的模型请求走你自己的接口。

- 生图、生视频的模型列表里各多一项带「自定义」标记的模型
- 选中自定义模型时走你的 API，积分试算为 0
- 开启 `FORCE_CUSTOM_ALL=1` 后，画布里**所有**生图/生视频请求都转到你的接口，包括 Agent 默认挑的官方模型
- Agent 的主模型、上下文压缩、子 Agent 一起改到本机 shim，再由 shim 转发到 `AGENT_BASE_URL`，不再消耗平台 token 额度

## 系统要求

- Windows
- [Node.js](https://nodejs.org/) ≥ 18
- 已安装 LibTV Desktop

## 30 秒上手

1. 把本仓库放到 LibTV 安装目录旁，或任意目录后在启用时填写路径
   推荐：`D:\LibTV Desktop\libtv-custom-models`
2. 复制环境变量：

```bat
copy .env.example .env
```

编辑 `.env`，至少填生成和 Agent 要用的 Key：

```env
VIDEO_API_KEY=你的_vivix_key
FREEAI_API_KEY=你的_freeai_key
FREEAI_IMAGE_MODEL=gpt-image-2

AGENT_API_KEY=你的_chat_key
AGENT_BASE_URL=https://api.deepseek.com/v1
AGENT_MODEL=deepseek-flash
```

`AGENT_API_KEY` / `AGENT_BASE_URL` 留空时分别回退到 `FREEAI_API_KEY` 和 `FREEAI_BASE_URL/v1`。`AGENT_MODEL` 必须是上游接口真实存在的模型 ID；DeepSeek 官方只接受 `deepseek-flash`、`deepseek-v4-pro`，写成 `deepseek-v4.1-flash` 会被拒绝。

3. 双击 **`一键启用.bat`**
   （定位 LibTV → patch 客户端与内核 → 后台启动 shim）
4. **完全退出并重启** LibTV Desktop
5. 新建画布 → 生成图片或生成视频 → 选择带「自定义」标记的模型

还原：双击 **`一键还原.bat`**（同时还原客户端注入和 Agent 内核配置）

## 环境变量

| 变量 | 作用 |
|------|------|
| `VIDEO_API_KEY` / `VIDEO_BASE_URL` | Vivix 的 Key 和地址 |
| `FREEAI_API_KEY` / `FREEAI_BASE_URL` | FreeAI（TokenGo 网关）的 Key 和地址 |
| `FREEAI_VIDEO_MODEL` | 生视频用的上游模型名 |
| `FREEAI_IMAGE_MODEL` | 生图用的上游模型名 |
| `AGENT_API_KEY` / `AGENT_BASE_URL` / `AGENT_MODEL` | Agent 对话的上游接口，OpenAI 兼容 |
| `FORCE_CUSTOM_ALL` | `1` = 所有画布生成都转到自定义模型；`0` = 只有选中自定义模型才转 |
| `FORCE_IMAGE_MODEL` / `FORCE_VIDEO_MODEL` | 强制转接时使用的自定义模型 ID |

## 新增自定义模型

双击 **`新增模型.bat`**，按提示填写：

| 字段 | 说明 |
|------|------|
| 类型 | `image` 或 `video` |
| Provider | `vivix` 或 `freeai`（生图目前仅 `freeai`） |
| 显示名称 | 出现在「全部模型」 |
| 短名 | 底部栏缩写 |
| 模型 ID | 建议 `custom-xxx` |
| 上游模型名 | 实际调用的远端模型 |

或命令行：

```bat
node scripts\add-model.mjs --kind image --provider freeai --id custom-freeai-image --name "FreeAI 生图" --upstream gpt-image-2
node scripts\add-model.mjs --list
```

新增后再次运行 **`一键启用.bat`**，然后重启 LibTV。

模型定义保存在 [`models.json`](./models.json)。

## 脚本说明

| 文件 | 作用 |
|------|------|
| `一键启用.bat` | 定位安装目录 → patch 客户端 + Agent 内核 → 后台启动 shim |
| `新增模型.bat` | 交互式写入 `models.json` |
| `一键还原.bat` | 还原全部 patch 并尝试停止 shim |
| `启动Shim.bat` | 仅前台启动适配层（调试用） |

等价 npm：

```bat
npm run enable
npm run add-model
npm run disable
npm start
```

## 工作原理（简要）

1. 本地 shim（默认 `127.0.0.1:18787`）注入 `tool_spec` / `supportModels`，并选择性转发生成请求
2. 模型目录不只画布那份。画布「全部模型」是远端配置 `182`，内置 Agent 的模型菜单是 `appSupportModels`（`355`）。这两份，以及任何已经带模型列表的配置，都会插入自定义项；条目的 `platform` 含 `app`，才能通过 Agent 菜单的平台过滤
3. 客户端硬注入：保证模型选择器 `support ∩ schema` 能看到自定义项，生图和生视频分别按 `imageModels` / `videoModels` 注入
4. 生成时按 `modelKey` 判断：自定义 → Vivix/FreeAI；其它 → 原样代理 LibTV。开启 `FORCE_CUSTOM_ALL=1` 后，官方 `modelKey` 也会被换成 `FORCE_IMAGE_MODEL` / `FORCE_VIDEO_MODEL`，积分试算直接返回 0
5. Agent 侧把 `resources/canda/config/kernel*.json` 的 `llm.gateway_protocol` 改成 `openai_compatible`，`base_url` 指向 `http://127.0.0.1:18787/v1`，并同步更新 `manifest.json` 里的 SHA256，否则内核会拒绝启动。内核发出的 `/v1/chat/completions` 由 shim 原样转发到 `AGENT_BASE_URL`

健康检查：<http://127.0.0.1:18787/health>，会列出 `forceAll`、`agentModel` 和 Key 是否就绪。

## 注意

- LibTV 软件更新可能覆盖 `resources\liblibtv` 和 `resources\canda`，更新后请再跑一次 **一键启用**
- 改 `.env` 后要重跑 **一键启用**：shim 只在启动时读环境变量
- 不要把 `.env` 提交到 Git（已在 `.gitignore`）
- shim 重启后，内存中的进行中 `taskId` 会丢失
- 若之后在 LibTV 里改用自带 BYOK，请先跑 **一键还原**，避免两套模型来源互相覆盖

## License

MIT
