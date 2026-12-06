import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveLibtvRoot } from "../src/paths.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const libtvRoot = resolveLibtvRoot();
if (!fs.existsSync(libtvRoot)) {
  console.error(`未找到 LibTV 资源目录: ${libtvRoot}`);
  console.error("请先运行 一键启用.bat 或设置 LIBTV_DESKTOP_ROOT / 写入 .libtv-path");
  process.exit(1);
}

const PORT = process.env.PORT || "18787";
const HOST = process.env.HOST || "127.0.0.1";
const base = `http://${HOST}:${PORT}`;

const pairs = [
  ["/api/task/generation/create", `${base}/api/task/generation/create`],
  ["/api/task/generation/progress", `${base}/api/task/generation/progress`],
  ["/api/task/generation/progress/batch", `${base}/api/task/generation/progress/batch`],
  ["/api/task/generation/stop/batch", `${base}/api/task/generation/stop/batch`],
  ["/api/task/generation/power/calculator", `${base}/api/task/generation/power/calculator`],
  [
    "/api/task/generation/power/calculator/batch",
    `${base}/api/task/generation/power/calculator/batch`,
  ],
  ["/api/tool_spec/list", `${base}/api/tool_spec/list`],
  // supportModels remote config (「全部模型」 list). apiClient uses this relative path.
  [
    "/landing-activities/getById?id=",
    `${base}/api/www/landing-activities/getById?id=`,
  ],
  [
    "/api/www/landing-activities/getById",
    `${base}/api/www/landing-activities/getById`,
  ],
];

const undo = process.argv.includes("--undo");

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && entry.name.endsWith(".js")) out.push(full);
  }
  return out;
}

function patchText(text) {
  let next = text;
  for (const [rel, abs] of pairs) {
    if (undo) {
      next = next.replaceAll(`"${abs}"`, `"${rel}"`);
      next = next.replaceAll(
        new RegExp(`"http://127\\.0\\.0\\.1:\\d+${rel.replaceAll("/", "\\/")}"`, "g"),
        `"${rel}"`,
      );
    } else {
      // Prefer restoring any previous shim absolute URL back to relative first,
      // then write the current absolute target. Keeps re-patch idempotent.
      next = next.replaceAll(
        new RegExp(`"http://127\\.0\\.0\\.1:\\d+${rel.replaceAll("/", "\\/")}"`, "g"),
        `"${rel}"`,
      );
      next = next.replaceAll(`"${rel}"`, `"${abs}"`);
    }
  }
  return next;
}

const files = walk(libtvRoot).filter((file) => {
  const text = fs.readFileSync(file, "utf8");
  return (
    text.includes("/api/task/generation/create") ||
    text.includes("/api/tool_spec/list") ||
    text.includes("landing-activities/getById")
  );
});

if (!files.length) {
  console.error("未找到可 patch 的 liblibtv JS 文件");
  process.exit(1);
}

let changedFiles = 0;
for (const file of files) {
  const original = fs.readFileSync(file, "utf8");
  const text = patchText(original);
  if (text === original) continue;
  const bak = `${file}.pre-video-shim.bak`;
  if (!fs.existsSync(bak)) fs.copyFileSync(file, bak);
  fs.writeFileSync(file, text, "utf8");
  changedFiles += 1;
  console.log(`${undo ? "restored" : "patched"}: ${path.relative(libtvRoot, file)}`);
}

if (!changedFiles) {
  console.log(undo ? "没有需要还原的改动（或已还原）" : "没有需要 patch 的路径（可能已是最新）");
} else {
  console.log(`完成，共处理 ${changedFiles} 个文件。请完全退出并重启 LibTV Desktop。`);
}
