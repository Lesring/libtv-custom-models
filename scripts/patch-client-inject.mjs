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
/**
 * Runtime helpers must live on globalThis — Turbopack packs each module in its
 * own function scope, so a sibling "use strict" block cannot see local helpers.
 */
function buildInjectRuntime() {
  const modelsJson = JSON.stringify(CUSTOM_MODELS);
  const iconJson = JSON.stringify(ICON);
  return `${MARK}(()=>{
const g=typeof globalThis!=="undefined"?globalThis:window;
g.__cvShimCustoms=function(){return ${modelsJson};};
g.__cvShimLog=function(tag,data){try{var k="__cvShimN_"+tag;var n=g[k]||0;if(n>=8)return;g[k]=n+1;console.log("[cvShim] "+tag+" #"+(n+1)+" "+JSON.stringify(data))}catch(e){}};
g.__cvShimClone=function(e){try{return JSON.parse(JSON.stringify(e))}catch(x){return Object.assign({},e)}};
g.__cvShimKind=function(m){return m&&m.kind==="image"?"image":"video"};
g.__cvShimRatio=function(){return{component:"singleButton",default:"16:9",displayNameI18nKey:"schema:ratio",enum:["16:9","9:16","1:1","4:3","3:4"].map(function(v){return{displayName:v,value:v}})}};
g.__cvShimResolution=function(kind){var vals=kind==="image"?["1K","2K","4K"]:["480p","720p","1080p"];return{component:"singleButton",default:vals[0],displayNameI18nKey:"schema:clarity",enum:vals.map(function(v){return{displayName:v.toUpperCase(),value:v}})}};
g.__cvShimSupportEntry=function(m,tpl){
  var base=tpl&&typeof tpl==="object"?g.__cvShimClone(tpl):{};
  base.modelKey=m.id;
  base.modelName=m.name;
  base.description=m.description||base.description||"";
  if(!base.icon)base.icon=${iconJson};
  if(!Array.isArray(base.prefix))base.prefix=[];
  base.vip=false;
  if(!base.estimatedTime)base.estimatedTime=g.__cvShimKind(m)==="image"?"30s":"3min";
  delete base.memberOnly;
  delete base.vipOnly;
  delete base.disable;
  delete base.disabled;
  return base;
};
g.__cvShimSchemaEntry=function(m,tpl){
  var kind=g.__cvShimKind(m);
  var usable=!!(tpl&&typeof tpl==="object"&&(tpl.properties||tpl.config));
  var s=usable?g.__cvShimClone(tpl):{};
  ["icon","vip","labels","platform","aliasName","estimatedTime","description","prefix","studio","disable","disabled"].forEach(function(k){delete s[k]});
  s.modelKey=m.id;
  s.modelName=m.name;
  var props=s.properties&&typeof s.properties==="object"?Object.assign({},s.properties):{};
  if(!props.prompt||typeof props.prompt!=="object")props.prompt={maxLength:4000};
  if(!props.ratio)props.ratio=g.__cvShimRatio();
  if(!props.resolution)props.resolution=g.__cvShimResolution(kind);
  if(kind==="video"&&!props.duration)props.duration={component:"slider",default:8,min:4,max:15,step:1,displayNameI18nKey:"schema:videoDuration"};
  if(kind==="video"){
    var items=props.modeType&&typeof props.modeType==="object"&&props.modeType.items&&typeof props.modeType.items==="object"?Object.assign({},props.modeType.items):{};
    if(!items.text2video)items.text2video=[0,0];
    props.modeType=Object.assign({},props.modeType||{},{items:items});
  }
  s.properties=props;
  var cfg0=s.config&&typeof s.config==="object"?s.config:null;
  var modeKey=kind==="image"?"text2image":"text2video";
  var otherKey=kind==="image"?"image2image":"image2video";
  if(cfg0&&cfg0.settings&&typeof cfg0.settings==="object"&&!Array.isArray(cfg0.settings)
     &&Array.isArray(cfg0.settings[modeKey])&&cfg0.settings[modeKey].length>0
     &&props.prompt&&props.ratio&&props.resolution){
    return s;
  }
  var avail=Object.keys(props);
  var common=["prompt","ratio","resolution"].filter(function(k){return avail.indexOf(k)>=0});
  if(kind==="video"&&avail.indexOf("duration")>=0)common.push("duration");
  var cfg=s.config&&typeof s.config==="object"?Object.assign({},s.config):{};
  var prior=cfg.settings&&typeof cfg.settings==="object"&&!Array.isArray(cfg.settings)?cfg.settings:{};
  var carried=[].concat(prior[modeKey]||[],prior[otherKey]||[]).filter(function(k){return avail.indexOf(k)>=0});
  var merged=[];
  common.concat(carried).forEach(function(k){if(merged.indexOf(k)<0)merged.push(k)});
  var settings=Object.assign({},prior);
  settings[modeKey]=merged;
  settings[otherKey]=merged;
  cfg.settings=settings;
  s.config=cfg;
  return s;
};
g.__cvShimFillList=function(list,kind){
  var arr=Array.isArray(list)?list:[];
  var have={};
  arr.forEach(function(v){if(v&&v.modelKey)have[v.modelKey]=1});
  var tpl=null;
  for(var i=0;i<arr.length;i++){if(arr[i]&&arr[i].icon){tpl=arr[i];break}}
  if(!tpl)tpl=arr[0]||null;
  var extras=[];
  g.__cvShimCustoms().forEach(function(m){if(g.__cvShimKind(m)!==kind||have[m.id])return;extras.push(g.__cvShimSupportEntry(m,tpl))});
  return extras.length?extras.concat(arr):list;
};
g.__cvShimFillMap=function(map,kind){
  // Only ever append to a real map. Creating one from null could wipe the
  // official entries if the schema has not hydrated yet.
  if(!map||typeof map!=="object"||Array.isArray(map))return map;
  var next=Object.assign({},map);
  var tpl=null;
  for(var k in next){var v=next[k];if(v&&typeof v==="object"&&(v.properties||v.config)){tpl=v;break}}
  var changed=false;
  g.__cvShimCustoms().forEach(function(m){if(g.__cvShimKind(m)!==kind||next[m.id])return;next[m.id]=g.__cvShimSchemaEntry(m,tpl);changed=true});
  return changed?next:map;
};
g.__cvShimInjectSupport=function(s){
  if(!s||typeof s!=="object")return s;
  var out=s;
  var changed=false;
  [["video","video"],["image","image"],["enhanceImage","image"],["scriptImage","image"]].forEach(function(pair){
    var key=pair[0];
    if(!Array.isArray(s[key]))return;
    var next=g.__cvShimFillList(s[key],pair[1]);
    if(next===s[key])return;
    if(!changed){out=Object.assign({},s);changed=true}
    out[key]=next;
  });
  try{
    var probe={keys:Object.keys(s)};
    ["image","video"].forEach(function(k){
      if(!Array.isArray(out[k]))return;
      probe[k]={count:out[k].length,custom:out[k].filter(function(x){return x&&String(x.modelKey||"").indexOf("custom-")===0}).map(function(x){return x.modelKey})};
    });
    g.__cvShimLog("support",probe);
  }catch(e){}  return changed?out:s;
};
g.__cvShimInjectSchema=function(s){
  if(!s||typeof s!=="object")return s;
  var out=s;
  var changed=false;
  [["videoModels","video"],["imageModels","image"],["video","video"],["image","image"],["scriptImage","image"],["enhanceImage","image"]].forEach(function(pair){
    var key=pair[0];
    var map=s[key];
    if(!map||typeof map!=="object"||Array.isArray(map))return;
    var next=g.__cvShimFillMap(map,pair[1]);
    if(next===map)return;
    if(!changed){out=Object.assign({},s);changed=true}
    out[key]=next;
  });
  try{
    var probe={keys:Object.keys(s)};
    ["imageModels","videoModels","image","video"].forEach(function(k){
      var m=out[k];
      if(!m||typeof m!=="object"||Array.isArray(m))return;
      probe[k]={count:Object.keys(m).length,hasCustom:Object.keys(m).filter(function(x){return x.indexOf("custom-")===0})};
    });
    g.__cvShimLog("schema",probe);
  }catch(e){}
  return changed?out:s;
};
g.__cvShimDetectKind=function(schema){
  var blob=JSON.stringify(schema||{}).slice(0,8000);
  var image=/text2image|image2image/.test(blob);
  var video=/2video/.test(blob);
  if(image&&!video)return"image";
  return"video";
};
g.__cvShimInjectCatalog=function(available,backendSupport,backendSchema,resolveExecutionSource,freezeItem){
  var kind=g.__cvShimDetectKind(backendSchema);
  var customs=g.__cvShimCustoms().filter(function(m){return g.__cvShimKind(m)===kind});
  var schemaObj=backendSchema&&typeof backendSchema==="object"?Object.assign({},backendSchema):{};
  var tpl=null;
  for(var k in schemaObj){var v=schemaObj[k];if(v&&typeof v==="object"&&(v.properties||v.config)){tpl=v;break}}
  customs.forEach(function(m){if(!schemaObj[m.id])schemaObj[m.id]=g.__cvShimSchemaEntry(m,tpl)});
  var schemaMap=Object.freeze(Object.fromEntries(Object.entries(schemaObj).map(function(entry){return[entry[0],freezeItem(entry[1])]})));
  var resolve=function(key){return schemaMap[key]!==undefined?schemaMap[key]:null};
  var supportIn=Array.isArray(backendSupport)?backendSupport.slice():[];
  var have={};
  supportIn.forEach(function(v){if(v&&v.modelKey)have[v.modelKey]=1});
  var stpl=null;
  for(var i=0;i<supportIn.length;i++){if(supportIn[i]&&supportIn[i].icon){stpl=supportIn[i];break}}
  if(!stpl)stpl=supportIn[0]||null;
  customs.forEach(function(m){if(!have[m.id])supportIn.unshift(g.__cvShimSupportEntry(m,stpl))});
  var out=new Map;
  supportIn.forEach(function(item){
    if(!item||typeof item!=="object")return;
    var key=typeof item.modelKey==="string"&&item.modelKey?item.modelKey:null;
    if(!key)return;
    var sch=resolve(key);
    if(sch===null)return;
    out.set(key,freezeItem(Object.assign({},item,{modelKey:key,executionSource:resolveExecutionSource(sch)})));
  });
  var nextAvailable=available;
  if(available instanceof Set){
    nextAvailable=new Set(available);
    customs.forEach(function(m){nextAvailable.add(m.id)});
  }else if(Array.isArray(available)){
    nextAvailable=available.slice();
    customs.forEach(function(m){if(nextAvailable.indexOf(m.id)<0)nextAvailable.push(m.id)});
  }
  return Object.freeze({available:nextAvailable,resolve:resolve,schemaMap:schemaMap,supportList:Object.freeze(Array.from(out.values()))});
};
})();`;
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

  // Client / SSR setInitData supportModels. LibTV renames locals between builds
  // (var=i let=n, var=i let=r, ...), so match identifiers instead of literals.
  const supportRe =
    /if\(void 0!==(\w+)\.supportModels\)\{var (\w+);(\w+)\.supportModelsLoaded=null!==\1\.supportModels;let (\w+)=\(\2=\1\.supportModels,/g;
  const supportNext = next.replace(supportRe, (full, src, tmp, target, local) => {
    changed = true;
    return `if(void 0!==${src}.supportModels){var ${tmp};${target}.supportModelsLoaded=null!==${src}.supportModels;let ${local}=(${tmp}=__cvShimInjectSupport(${src}.supportModels),`;
  });
  next = supportNext;

  // Older/shorter shape without the supportModelsLoaded assignment.
  const shortSupportRe =
    /if\(void 0!==(\w+)\.supportModels\)\{var (\w+);let (\w+)=\(\2=\1\.supportModels,/g;
  next = next.replace(shortSupportRe, (full, src, tmp, local) => {
    changed = true;
    return `if(void 0!==${src}.supportModels){var ${tmp};let ${local}=(${tmp}=__cvShimInjectSupport(${src}.supportModels),`;
  });

  // modelSchema branch
  const schemaRe =
    /if\(void 0!==(\w+)\.modelSchema\)\{let (\w+)=(\w+)\.modelSchema,(\w+)=\2\?\.default;/g;
  next = next.replace(schemaRe, (full, src, local, from, def) => {
    changed = true;
    return `if(void 0!==${src}.modelSchema){let ${local}=__cvShimInjectSchema(${from}.modelSchema),${def}=${local}?.default;`;
  });

  // The global store derives `schema`/`support` through a policy filter and a
  // post-processing step, so payload-level wrapping is not enough: wrap the
  // derived values instead. This survives identifier renames.
  const derivedSchemaRe = /(\w+)\.schema=c\(\1\.rawSchema,([\w.]+)\)/g;
  next = next.replace(derivedSchemaRe, (full, target, policy) => {
    if (full.includes("__cvShimInjectSchema(")) return full;
    changed = true;
    return `${target}.schema=__cvShimInjectSchema(c(${target}.rawSchema,${policy}))`;
  });

  const derivedSupportRe = /(\w+)\.support=g\(\1\.support\)/g;
  next = next.replace(derivedSupportRe, (full, target) => {
    changed = true;
    return `${target}.support=__cvShimInjectSupport(g(${target}.support))`;
  });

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
