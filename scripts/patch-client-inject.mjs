/**
 * Hard-inject custom video models into LibTV client/SSR bundles.
 *
 * Why: the model picker builds supportList = backendSupport ∩ backendSchema.
 * Shim injection alone can miss if Electron blocks localhost, remote-config is
 * cached, or schema hydrates before tool_spec returns customs.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModelsConfig, resolveLibtvRoot } from "../src/paths.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const libtvRoot = resolveLibtvRoot();
const undo = process.argv.includes("--undo");
const MARK = "/*__CUSTOM_VIDEO_SHIM_INJECT__*/";

if (!fs.existsSync(libtvRoot)) {
  console.error(`未找到 LibTV 资源目录: ${libtvRoot}`);
  console.error("请先运行 一键启用.bat 或设置 LIBTV_DESKTOP_ROOT / 写入 .libtv-path");
  process.exit(1);
}

const CUSTOM_MODELS = loadModelsConfig().models.map((m) => ({
  id: m.id,
  kind: String(m.kind || "video").toLowerCase() === "image" ? "image" : "video",
  name: m.displayName || m.name || m.id,
  alias: m.alias || m.provider || "Custom",
  description: m.description || "",
}));

const ICON =
  "https://libtv-res.liblib.art/upload-images/70a305c50c704a778db114468830617b/43df57d720f983795db62c96952a44a86d1bc27a.png";

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && entry.name.endsWith(".js")) out.push(full);
  }
  return out;
}

function backupOnce(file) {
  const bak = `${file}.pre-client-inject.bak`;
  if (!fs.existsSync(bak)) fs.copyFileSync(file, bak);
  return bak;
}

function restoreFromBackup(file) {
  const bak = `${file}.pre-client-inject.bak`;
  if (!fs.existsSync(bak)) return false;
  fs.copyFileSync(bak, file);
  return true;
}

/**
 * Runtime helpers must live on globalThis — Turbopack packs each module in its
 * own function scope, so a sibling "use strict" block cannot see local helpers.
 */
function buildInjectRuntime() {
  const modelsJson = JSON.stringify(CUSTOM_MODELS);
  return `${MARK}(()=>{const g=typeof globalThis!=="undefined"?globalThis:window;g.__cvShimCustoms=function(){return ${modelsJson};};g.__cvShimClone=function(e){try{return JSON.parse(JSON.stringify(e))}catch{return Object.assign({},e)}};g.__cvShimKind=function(m){return m&&m.kind==="image"?"image":"video"};g.__cvShimPickTemplate=function(map){if(!map||"object"!=typeof map)return null;for(const k of["star-video2.5-flash","star-video2.5","wanx3.0","star-video2","seedream","gpt-image","flux"]){if(map[k])return map[k]}for(const v of Object.values(map))if(v&&"object"==typeof v)return v;return null};g.__cvShimSupportEntry=function(m,tpl){return{modelKey:m.id,modelName:m.name,aliasName:m.alias,platform:["web","app","pc"],description:m.description,vip:!1,studio:!0,prefix:[],labels:["自定义"],icon:(tpl&&tpl.icon)||${JSON.stringify(ICON)},estimatedTime:g.__cvShimKind(m)==="image"?"30s":"3min"}};g.__cvShimSchemaEntry=function(m,tpl){const image=g.__cvShimKind(m)==="image";const fallback=image?{modelKey:m.id,config:{generateTypes:["text2image","image2image"]},properties:{prompt:{type:"string"},modeType:{type:"string",enum:["text2image","image2image"]},settings:{type:"object",properties:{aspectRatio:{type:"string",enum:["1:1","16:9","9:16","4:3","3:4"],default:"1:1"},resolution:{type:"string",enum:["1K","2K","4K"],default:"2K"}}}}}:{modelKey:m.id,config:{generateTypes:["text2video","image2video","mixed2video"]},properties:{prompt:{type:"string"},modeType:{type:"string",enum:["text2video","image2video","mixed2video"]},duration:{type:"number",default:8},settings:{type:"object",properties:{aspectRatio:{type:"string",enum:["16:9","9:16","1:1"],default:"16:9"},resolution:{type:"string",enum:["720p","1080p"],default:"720p"}}}}};const s=g.__cvShimClone(tpl||fallback);s.modelKey=m.id;s.modelName=m.name;if(s.config&&"object"==typeof s.config){s.config=Object.assign({},s.config);const extra=image?["text2image","image2image"]:["text2video","image2video","mixed2video"];const gt=s.config.generateTypes;s.config.generateTypes=Array.isArray(gt)?Array.from(new Set(gt.concat(extra))):extra}return s};g.__cvShimFillList=function(list,kind){const arr=Array.isArray(list)?list.slice():[];const have=new Set(arr.map(v=>v&&v.modelKey).filter(Boolean));const tpl=arr.find(v=>v&&v.icon)||arr[0]||null;const extras=[];for(const m of g.__cvShimCustoms()){if(g.__cvShimKind(m)!==kind||have.has(m.id))continue;extras.push(g.__cvShimSupportEntry(m,tpl))}return extras.length?extras.concat(arr):list};g.__cvShimInjectSupport=function(support){if(!support||"object"!=typeof support)return support;const video=g.__cvShimFillList(support.video,"video");const image=g.__cvShimFillList(support.image,"image");if(video===support.video&&image===support.image)return support;return Object.assign({},support,{video:video,image:image})};g.__cvShimFillMap=function(map,kind){const next=map&&"object"==typeof map?Object.assign({},map):{};const tpl=g.__cvShimPickTemplate(next);let changed=!1;for(const m of g.__cvShimCustoms()){if(g.__cvShimKind(m)!==kind||next[m.id])continue;next[m.id]=g.__cvShimSchemaEntry(m,tpl);changed=!0}return changed?next:map};g.__cvShimInjectSchema=function(schema){if(!schema||"object"!=typeof schema)return schema;const videoModels=g.__cvShimFillMap(schema.videoModels,"video");const imageModels=g.__cvShimFillMap(schema.imageModels,"image");if(videoModels===schema.videoModels&&imageModels===schema.imageModels)return schema;return Object.assign({},schema,{videoModels:videoModels||{},imageModels:imageModels||{}})};g.__cvShimDetectKind=function(schema){const blob=JSON.stringify(schema||{}).slice(0,8000);const image=/text2image|image2image/.test(blob);const video=/2video/.test(blob);if(image&&!video)return"image";return"video"};g.__cvShimInjectCatalog=function(available,backendSupport,backendSchema,resolveExecutionSource,freezeItem){const kind=g.__cvShimDetectKind(backendSchema);const customs=g.__cvShimCustoms().filter(m=>g.__cvShimKind(m)===kind);const schemaObj=backendSchema&&"object"==typeof backendSchema?Object.assign({},backendSchema):{};const tpl=g.__cvShimPickTemplate(schemaObj);for(const m of customs){if(!schemaObj[m.id])schemaObj[m.id]=g.__cvShimSchemaEntry(m,tpl)}const schemaMap=Object.freeze(Object.fromEntries(Object.entries(schemaObj).map(([k,v])=>[k,freezeItem(v)])));const resolve=k=>schemaMap?.[k]??null;const supportIn=Array.isArray(backendSupport)?backendSupport.slice():[];const have=new Set(supportIn.map(v=>v&&v.modelKey).filter(Boolean));const stpl=supportIn.find(v=>v&&v.icon)||supportIn[0]||null;for(const m of customs){if(!have.has(m.id))supportIn.unshift(g.__cvShimSupportEntry(m,stpl))}const out=new Map;for(const item of supportIn){if(!item||"object"!=typeof item)continue;const key=typeof item.modelKey==="string"&&item.modelKey?item.modelKey:null;if(!key)continue;const sch=resolve(key);if(null==sch)continue;out.set(key,freezeItem(Object.assign({},item,{modelKey:key,executionSource:resolveExecutionSource(sch)})))}let nextAvailable=available;if(available instanceof Set){nextAvailable=new Set(available);for(const m of customs)nextAvailable.add(m.id)}else if(Array.isArray(available)){nextAvailable=available.slice();for(const m of customs){if(!nextAvailable.includes(m.id))nextAvailable.push(m.id)}}return Object.freeze({available:nextAvailable,resolve,schemaMap,supportList:Object.freeze([...out.values()])})};})();`;
}

function replaceRuntime(text) {
  const runtime = buildInjectRuntime();
  const start = text.indexOf(MARK);
  if (start < 0) return text;
  const end = text.indexOf("})();", start);
  if (end < 0) return text;
  return text.slice(0, start) + runtime + text.slice(end + "})();".length);
}

const CATALOG_RE =
  /"S",0,function\(\{available:(\w+),backendSupport:(\w+),backendSchema:(\w+),resolveExecutionSource:(\w+)\}\)\{let (\w+)=null==\3\?null:Object\.freeze\(Object\.fromEntries\(Object\.entries\(\3\)\.map\(\(\[(\w+),(\w+)\]\)=>\[\6,(\w+)\(\7\)\]\)\)\),(\w+)=\w+=>\5\?\.\[\w+\]\?\?null,(\w+)=null;if\(null!=\2\)\{let \w+=new Map;for\(let \w+ of \2\)\{let \w+=function\(\w+\)\{if\("object"!=typeof \w+\|\|null===\w+\)return null;let \w+=\w+\.modelKey;return"string"==typeof \w+&&""!==\w+\?\w+:null\}\(\w+\);if\(null===\w+\)continue;let \w+=\9\(\w+\);null!==\w+&&\w+\.set\(\w+,\8\(\{\.\.\.\w+,modelKey:\w+,executionSource:\4\(\w+\)\}\)\)\}\10=Object\.freeze\(\[\.\.\.\w+\.values\(\)\]\)\}return Object\.freeze\(\{available:\1,resolve:\9,schemaMap:\5,supportList:\10\}\)\}/g;

function patchCatalogFunctions(text) {
  if (text.includes("__cvShimInjectCatalog")) return { text, changed: false };
  let changed = false;
  const next = text.replace(CATALOG_RE, (full, avail, support, schema, resolveExec, _schemaMap, _k, _v, freezeFn) => {
    changed = true;
    // Keep freeze helper name from original; inject runtime once per file separately.
    return `"S",0,function({available:${avail},backendSupport:${support},backendSchema:${schema},resolveExecutionSource:${resolveExec}}){return __cvShimInjectCatalog(${avail},${support},${schema},${resolveExec},${freezeFn})}`;
  });
  return { text: next, changed };
}

function patchSetInitData(text) {
  let changed = false;
  let next = text;

  // Client / SSR setInitData supportModels — LibTV update inserts
  // `*.supportModelsLoaded=null!==*.supportModels` between `var x;` and `let y=`.
  const supportPatterns = [
    [
      "if(void 0!==e.supportModels){var i;let n=(i=e.supportModels,i?Object.fromEntries",
      "if(void 0!==e.supportModels){var i;let n=(i=__cvShimInjectSupport(e.supportModels),i?Object.fromEntries",
    ],
    [
      "if(void 0!==e.supportModels){var i;t.supportModelsLoaded=null!==e.supportModels;let n=(i=e.supportModels,i?Object.fromEntries",
      "if(void 0!==e.supportModels){var i;t.supportModelsLoaded=null!==e.supportModels;let n=(i=__cvShimInjectSupport(e.supportModels),i?Object.fromEntries",
    ],
    [
      "if(void 0!==a.supportModels){var b;let c=(b=a.supportModels,b?Object.fromEntries",
      "if(void 0!==a.supportModels){var b;let c=(b=__cvShimInjectSupport(a.supportModels),b?Object.fromEntries",
    ],
    [
      "if(void 0!==a.supportModels){var c;let d=(c=a.supportModels,c?Object.fromEntries",
      "if(void 0!==a.supportModels){var c;let d=(c=__cvShimInjectSupport(a.supportModels),c?Object.fromEntries",
    ],
    [
      "if(void 0!==a.supportModels){var c;b.supportModelsLoaded=null!==a.supportModels;let d=(c=a.supportModels,c?Object.fromEntries",
      "if(void 0!==a.supportModels){var c;b.supportModelsLoaded=null!==a.supportModels;let d=(c=__cvShimInjectSupport(a.supportModels),c?Object.fromEntries",
    ],
  ];
  for (const [from, to] of supportPatterns) {
    if (next.includes(from)) {
      next = next.replaceAll(from, to);
      changed = true;
    }
  }

  // modelSchema branch
  const schemaPatterns = [
    [
      "if(void 0!==e.modelSchema){let i=e.modelSchema,n=i?.default;",
      "if(void 0!==e.modelSchema){let i=__cvShimInjectSchema(e.modelSchema),n=i?.default;",
    ],
    [
      "if(void 0!==a.modelSchema){let b=a.modelSchema,c=b?.default;",
      "if(void 0!==a.modelSchema){let b=__cvShimInjectSchema(a.modelSchema),c=b?.default;",
    ],
    [
      "if(void 0!==a.modelSchema){let c=a.modelSchema,d=c?.default;",
      "if(void 0!==a.modelSchema){let c=__cvShimInjectSchema(a.modelSchema),d=c?.default;",
    ],
  ];
  for (const [from, to] of schemaPatterns) {
    if (next.includes(from)) {
      next = next.replaceAll(from, to);
      changed = true;
    }
  }

  // Call sites: remote-config cache can feed supportModels without hitting shim.
  // Wrap every setInitData({supportModels:X}) once.
  const callSiteRe =
    /setInitData\(\{supportModels:(?!__cvShimInjectSupport\()([^}]+)\}\)/g;
  const callNext = next.replace(callSiteRe, (full, expr) => {
    changed = true;
    return `setInitData({supportModels:__cvShimInjectSupport(${expr})})`;
  });
  next = callNext;

  return { text: next, changed };
}

function ensureRuntime(text) {
  if (text.includes(MARK)) return replaceRuntime(text);
  // Prefer placing after "use strict"
  if (text.includes('"use strict";')) {
    return text.replace('"use strict";', `"use strict";${buildInjectRuntime()}`);
  }
  return buildInjectRuntime() + text;
}

function needsRuntime(text) {
  return (
    text.includes("__cvShimInjectCatalog") ||
    text.includes("__cvShimInjectSupport") ||
    text.includes("__cvShimInjectSchema")
  );
}

const roots = [
  path.join(libtvRoot, "prod", "apps", "liblibtv", "public", "_next", "static", "chunks"),
  path.join(libtvRoot, "prod", "apps", "liblibtv", "build", "server", "chunks", "ssr"),
];

const files = roots.flatMap((r) => walk(r));
let patched = 0;
let restored = 0;
let skipped = 0;

for (const file of files) {
  if (undo) {
    if (restoreFromBackup(file)) {
      restored += 1;
      console.log(`restored: ${path.relative(libtvRoot, file)}`);
    }
    continue;
  }

  const original = fs.readFileSync(file, "utf8");
  if (
    !original.includes("backendSupport") &&
    !original.includes("supportModels") &&
    !original.includes("modelSchema")
  ) {
    continue;
  }

  let text = original;
  let fileChanged = false;

  const cat = patchCatalogFunctions(text);
  text = cat.text;
  fileChanged = fileChanged || cat.changed;

  const init = patchSetInitData(text);
  text = init.text;
  fileChanged = fileChanged || init.changed;

  if (text.includes(MARK) || needsRuntime(text)) {
    const withRuntime = ensureRuntime(text);
    if (withRuntime !== text) {
      text = withRuntime;
      fileChanged = true;
    }
  }

  if (!fileChanged || text === original) {
    if (original.includes(MARK)) skipped += 1;
    continue;
  }

  backupOnce(file);
  fs.writeFileSync(file, text, "utf8");
  patched += 1;
  console.log(`patched: ${path.relative(libtvRoot, file)}`);
}

if (undo) {
  console.log(`完成还原，共 ${restored} 个文件。请完全退出并重启 LibTV Desktop。`);
} else if (!patched) {
  console.log(
    skipped
      ? `没有新改动（已注入 ${skipped} 个文件）。`
      : "没有匹配到可注入的客户端代码，请检查 LibTV 资源路径。",
  );
} else {
  console.log(`完成，硬注入 ${patched} 个文件。请完全退出并重启 LibTV Desktop。`);
}
