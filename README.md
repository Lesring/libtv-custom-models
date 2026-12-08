# LibTV Custom Models

给 [LibTV Desktop](https://www.liblib.tv) 一键接入**自定义视频模型**（Vivix / FreeAI）。

- 模型列表里会出现你的自定义项
- **只有选中自定义模型**时才走你的 API
- 官方模型仍转发到 LibTV 官方接口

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

编辑 `.env`，至少填一个 Key：

```env
VIDEO_API_KEY=你的_vivix_key
FREEAI_API_KEY=你的_freeai_key
```

3. 双击 **`一键启用.bat`**  
   （会自动定位 LibTV、注入客户端、启动本地 shim）
4. **完全退出并重启** LibTV Desktop
5. 新建画布 → 生成视频 → 选择 **FreeAI / Vivix** 自定义模型

还原：双击 **`一键还原.bat`**

## 新增自定义模型

双击 **`新增模型.bat`**，按提示填写：

| 字段 | 说明 |
|------|------|
| Provider | `vivix` 或 `freeai` |
| 显示名称 | 出现在「全部模型」 |
| 短名 | 底部栏缩写 |
| 模型 ID | 建议 `custom-xxx` |
| 上游模型名 | 实际调用的远端模型 |

或命令行：

```bat
node scripts\add-model.mjs --id custom-freeai-foo --provider freeai --name "我的 FreeAI 模型" --alias Foo
```

查看列表：

```bat
npm run models
```

新增后再次运行 **`一键启用.bat`**，然后重启 LibTV。

模型定义保存在 [`models.json`](./models.json)。

## 脚本说明

| 文件 | 作用 |
|------|------|
| `一键启用.bat` | 定位安装目录 → patch → 后台启动 shim |
| `新增模型.bat` | 交互式写入 `models.json` |
| `一键还原.bat` | 还原 patch 并尝试停止 shim |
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
2. 模型目录不只画布那份。画布「全部模型」是远端配置 `182`，内置 Agent 的模型菜单是 `appSupportModels`（`355`）。这两份，以及任何已经带视频模型列表的配置，都会插入自定义项；条目的 `platform` 含 `app`，才能通过 Agent 菜单的平台过滤  
3. 客户端硬注入：保证模型选择器 `support ∩ schema` 能看到自定义项  
4. 生成时按 `modelKey` 判断：自定义 → Vivix/FreeAI；其它 → 原样代理 LibTV

健康检查：http://127.0.0.1:18787/health

## 注意

- LibTV 软件更新可能覆盖 `resources\liblibtv`，更新后请再跑一次 **一键启用**
- 不要把 `.env` 提交到 Git（已在 `.gitignore`）
- shim 重启后，内存中的进行中 `taskId` 会丢失

## License

MIT
