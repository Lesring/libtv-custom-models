import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const packageRoot = path.resolve(__dirname, "..");

/**
 * Resolve LibTV Desktop install root.
 * Priority: LIBTV_DESKTOP_ROOT env → .libtv-path file → parent folder.
 */
export function resolveDesktopRoot() {
  const fromEnv = process.env.LIBTV_DESKTOP_ROOT?.trim();
  if (fromEnv) return path.resolve(fromEnv);

  const marker = path.join(packageRoot, ".libtv-path");
  if (fs.existsSync(marker)) {
    const raw = fs.readFileSync(marker, "utf8").trim().split(/\r?\n/u)[0]?.trim();
    if (raw) return path.resolve(raw);
  }

  return path.resolve(packageRoot, "..");
}

export function resolveLibtvRoot() {
  return path.join(resolveDesktopRoot(), "resources", "liblibtv");
}

export function writeDesktopRoot(desktopRoot) {
  const abs = path.resolve(desktopRoot);
  fs.writeFileSync(path.join(packageRoot, ".libtv-path"), `${abs}\n`, "utf8");
  return abs;
}

export function modelsJsonPath() {
  return path.join(packageRoot, "models.json");
}

export function loadModelsConfig() {
  const file = modelsJsonPath();
  if (!fs.existsSync(file)) {
    return { models: [] };
  }
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  const models = Array.isArray(raw?.models) ? raw.models : [];
  return { models };
}

export function saveModelsConfig(config) {
  const payload = {
    models: Array.isArray(config.models) ? config.models : [],
  };
  fs.writeFileSync(modelsJsonPath(), `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}
