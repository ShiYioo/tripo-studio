// High-level Tripo Studio 3D workflows aligned verbatim with live Tripo Studio MCP (`https://msapi.tripo3d.ai/mcp`):
// image preprocessing (multiview/split/upscale), text/image/multiview generation with full official HD & Smart Mesh
// controls, retexturing (+ Texture 4.0 / Native / PBR / texture upscale / UV unwrap), Smart Low-Poly P1/P2, remesh,
// segmentation & part completion, rigging, preset & text-to-motion animation, cloud library, and 6-format export.
import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import { adaptArguments, TripoMcpClient } from "./mcp.mjs";
import { readJsonFile, writeJsonFile } from "./oauth.mjs";

const POLL_INITIAL_MS = 2_000;
const POLL_STEADY_MS = 3_000;
const RECEIPT_TTL_MS = 24 * 60 * 60 * 1000;
const RIG_MAX_AGE_MS = 6 * 24 * 60 * 60 * 1000;
const RECEIPTS_DIR = "pending-tasks";
const RIGS_DIR = "rigs";
const VIEWS = ["front", "left", "back", "right"];
const MAX_RETARGET_ANIMATIONS = 5;
const MAX_STAGE_IMAGE_BYTES = 20 * 1024 * 1024;

export const MODELS = {
  "v3.5-20261108": {
    title: "Tripo HD v3.5",
    family: "hd",
    quadAllowed: false,
    geometryQualityAllowed: true,
    faces: [500, 2_000_000, 2_000_000],
    detailedFaces: [500, 5_000_000, 5_000_000],
  },
  "Nexus-v2.0-20260801": {
    title: "Tripo Smart Mesh P2",
    family: "smart_mesh",
    quadAllowed: true,
    defaultQuad: true,
    symmetryAllowed: true,
    faces: [500, 50_000, 5_000],
    quadFaces: [500, 25_000, 5_000],
  },
  "v3.1-20260211": {
    title: "Tripo HD v3.1",
    family: "hd",
    quadAllowed: true,
    geometryQualityAllowed: true,
    faces: [500, 1_000_000, 1_000_000],
    detailedFaces: [500, 2_000_000, 2_000_000],
    quadFaces: [500, 50_000, 10_000],
  },
  "Nexus-v1.0-20260214": {
    title: "Tripo Smart Mesh P1",
    family: "smart_mesh",
    quadAllowed: false,
    faces: [500, 20_000, 5_000],
  },
  "v3.0-20250812": {
    title: "Tripo HD v3.0",
    family: "hd",
    quadAllowed: true,
    faces: [20_000, 1_000_000, 1_000_000],
    quadFaces: [500, 50_000, 10_000],
  },
  "v2.5-20250123": {
    title: "Tripo HD v2.5",
    family: "hd",
    quadAllowed: true,
    faces: [20_000, 1_000_000, 1_000_000],
    quadFaces: [500, 50_000, 10_000],
  },
};

const MODEL_ALIASES = {
  P2: "Nexus-v2.0-20260801",
  p2: "Nexus-v2.0-20260801",
  P1: "Nexus-v1.0-20260214",
  p1: "Nexus-v1.0-20260214",
};

const TEXTURE_QUALITY_MAP = {
  "2K": "standard",
  "4K": "detailed",
  "8K": "extreme",
  standard: "standard",
  detailed: "detailed",
  extreme: "extreme",
};

const LOWPOLY_VERSION_MAP = {
  "P1.0": "P-v3.0-20260909",
  "P2.0": "P-v4.0-20261209",
  "P-v3.0-20260909": "P-v3.0-20260909",
  "P-v4.0-20261209": "P-v4.0-20261209",
};

export const RIG_TOPOLOGIES = ["biped", "quadruped", "hexapod", "octopod", "avian", "serpentine", "aquatic", "others"];
export const RIG_SPECS = ["tripo", "mixamo", "actorcore", "unity", "unreal", "vrm"];
export const EXPORT_FORMATS = ["glb", "fbx", "obj", "usdz", "stl", "3mf"];
export const EXPORT_ORIENTATIONS = ["+x", "-x", "+y", "-y", "+z", "-z"];
export const EXPORT_TEXTURE_SIZES = [512, 1024, 2048, 4096, 8192];
export const FBX_PRESETS = ["blender", "3dsmax", "mixamo"];
export const SEGMENTATION_GRANULARITIES = ["simple", "balanced", "detailed"];

const isRecord = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map((item) => (item === undefined ? "null" : canonical(item))).join(",")}]`;
  if (isRecord(value)) {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function storePath(host, dir, hexKey) {
  if (typeof host?.data !== "string" || !host.data || !/^[0-9a-f]{64}$/.test(hexKey)) return undefined;
  return path.join(host.data, dir, `${hexKey}.json`);
}

const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason ?? new Error("Cancelled"));
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason ?? new Error("Cancelled"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });

/** Recursively searches an MCP JSON payload for the first finite number matching any of `keys`. */
export function deepFindNumber(obj, keys, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 5) return undefined;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const hit = deepFindNumber(item, keys, depth + 1);
      if (hit !== undefined) return hit;
    }
    return undefined;
  }
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === "object") {
      const hit = deepFindNumber(v, keys, depth + 1);
      if (hit !== undefined) return hit;
    }
  }
  return undefined;
}

/** Recursively searches an MCP JSON payload for the first non-empty string matching any of `keys`. */
export function deepFindString(obj, keys, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 5) return undefined;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const hit = deepFindString(item, keys, depth + 1);
      if (hit) return hit;
    }
    return undefined;
  }
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === "object") {
      const hit = deepFindString(v, keys, depth + 1);
      if (hit) return hit;
    }
  }
  return undefined;
}

/** Recursively extracts an array of non-empty strings under any of `keys`. */
export function deepFindStrings(obj, keys, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 5) return [];
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const hit = deepFindStrings(item, keys, depth + 1);
      if (hit.length) return hit;
    }
    return [];
  }
  for (const key of keys) {
    const v = obj[key];
    if (Array.isArray(v)) {
      const list = v.filter((each) => typeof each === "string" && each.trim()).map((each) => each.trim());
      if (list.length) return list;
    }
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === "object") {
      const hit = deepFindStrings(v, keys, depth + 1);
      if (hit.length) return hit;
    }
  }
  return [];
}

function detectImageType(bytes, label = "Image") {
  if (!bytes.length) throw new Error(`${label} is empty.`);
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { contentType: "image/png", ext: "png" };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: "image/jpeg", ext: "jpg" };
  }
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") {
    return { contentType: "image/webp", ext: "webp" };
  }
  throw new Error(`${label} must be a PNG, JPEG, or WebP image.`);
}

/** Detects image MIME type from magic bytes (PNG, JPEG, WebP). */
export async function readProjectPicture(host, file) {
  const bytes = Buffer.from(await host.read(file));
  const { contentType, ext } = detectImageType(bytes, file);
  return { bytes, contentType, ext, sha256: sha256(bytes) };
}

/** Reads a local .glb file from the project and verifies GLB header bytes. */
export async function readProjectGlb(host, file) {
  const bytes = Buffer.from(await host.read(file));
  if (bytes.length < 12 || bytes.subarray(0, 4).toString("ascii") !== "glTF") {
    throw new Error(`${file} is not a valid binary .glb model.`);
  }
  return { bytes, sha256: sha256(bytes) };
}

/** Stages a base64-encoded image from the Studio workbench panel into the project media folder. */
export async function stageLocalImage(host, input) {
  const rawBase64 = String(input.base64 ?? "").replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "").trim();
  if (!rawBase64) throw new Error("Provide base64 image data.");
  const bytes = Buffer.from(rawBase64, "base64");
  if (bytes.length > MAX_STAGE_IMAGE_BYTES) throw new Error("Image exceeds the 20 MiB upload limit.");
  const { contentType, ext } = detectImageType(bytes, input.name || "Uploaded image");
  const stem = String(input.name ?? "input")
    .replace(/\.[^.]+$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "input";
  const fileName = `input-${stem}-${Date.now()}.${ext}`;
  const savedPath = await host.save(fileName, bytes);
  const relPath = typeof savedPath === "string" && host.project && savedPath.startsWith(host.project)
    ? path.relative(host.project, savedPath).split(path.sep).join("/")
    : `.ohmygame/media/plugins/tripo-studio/${fileName}`;
  return {
    text: `Staged image ${relPath}`,
    data: { path: relPath, fileName, contentType, bytes: bytes.length },
  };
}

/** Uploads bytes using a Tripo Studio upload grant (PUT with required_headers; never sends MCP bearer tokens). */
async function executeUploadGrant(host, grantData, bytes, fallbackContentType) {
  const grant = isRecord(grantData?.upload_grant) ? grantData.upload_grant : grantData;
  const uploadUrl = deepFindString(grant, ["upload_url", "uploadUrl", "url"]);
  const objectKey = deepFindString(grantData, ["object_key", "objectKey", "image_key", "file_token"]);
  if (!uploadUrl || !objectKey) {
    throw new Error("Tripo Studio did not return an upload URL and object key.");
  }
  const requiredHeaders = isRecord(grant?.required_headers)
    ? grant.required_headers
    : isRecord(grant?.headers)
      ? grant.headers
      : {};
  const headers = { "content-type": fallbackContentType };
  for (const [k, v] of Object.entries(requiredHeaders)) {
    if (typeof v === "string") headers[k.toLowerCase()] = v;
  }
  const putRes = await host.fetch(uploadUrl, {
    method: "PUT",
    headers,
    body: bytes,
    timeoutMs: 120_000,
    retries: 2,
  });
  if (!putRes.ok) {
    throw new Error(`Uploading asset to Tripo Studio failed (HTTP ${putRes.status}).`);
  }
  return objectKey;
}

async function uploadPicture(host, mcp, picture) {
  const tool = await mcp.findTool(["tripo_create_image_upload_grant"], /create_image_upload_grant/i);
  if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_create_image_upload_grant.");
  const { data } = await mcp.callTool(tool, {
    content_type: picture.contentType,
    size_bytes: picture.bytes.length,
  });
  return executeUploadGrant(host, data, picture.bytes, picture.contentType);
}

/** Uploads a local GLB and imports it into an owned Tripo Studio `source_model_id`. */
async function uploadAndImportModel(host, mcp, modelFile) {
  const grantTool = await mcp.findTool(["tripo_create_model_upload_grant"], /create_model_upload_grant/i);
  if (!grantTool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_create_model_upload_grant.");
  const { data: grantData } = await mcp.callTool(grantTool, {
    format: "glb",
    size_bytes: modelFile.bytes.length,
  });
  const resourceKey = await executeUploadGrant(host, grantData, modelFile.bytes, "application/octet-stream");

  const importTool = await mcp.findTool(["tripo_import_model"], /import_model/i);
  if (!importTool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_import_model.");
  const importKey = sha256(canonical({ entry: "import", sha256: modelFile.sha256, resourceKey }));
  const imported = await mcp.callTool(importTool, {
    idempotency_key: importKey,
    resource_key: resourceKey,
  });
  const taskId = deepFindString(imported.data, ["task_id", "taskId"]);
  const doneData = taskId ? await pollModelTask(host, mcp, taskId, "importing model") : imported.data;
  const modelId = extractModelId(doneData);
  if (!modelId) throw new Error("Tripo Studio model import did not return a model_id.");
  return modelId;
}

function extractTaskObject(data) {
  return isRecord(data?.task) ? data.task : isRecord(data) ? data : {};
}

function extractModelId(data) {
  const ids = deepFindStrings(data, ["model_ids", "modelIds"]);
  if (ids.length) return ids[0];
  return deepFindString(data, ["model_id", "modelId", "source_model_id"]);
}

function extractImageIds(data) {
  const ids = deepFindStrings(data, ["image_ids", "imageIds"]);
  if (ids.length) return ids;
  const single = deepFindString(data, ["image_id", "imageId"]);
  return single ? [single] : [];
}

function normalizeStatus(raw) {
  const s = String(raw ?? "").toLowerCase();
  if (["success", "succeeded", "completed", "done"].includes(s)) return "success";
  if (["fail", "failed", "error", "errored", "expire", "expired", "cancel", "cancelled", "canceled"].includes(s)) return "failed";
  return "running";
}

function projectRelPath(host, savedPath, fileName) {
  return typeof savedPath === "string" && host.project && savedPath.startsWith(host.project)
    ? path.relative(host.project, savedPath).split(path.sep).join("/")
    : `.ohmygame/media/plugins/tripo-studio/${fileName}`;
}

const idNote = (modelId) => (modelId ? ` (modelId: ${modelId})` : "");

/** Polls a Tripo Studio model task until terminal state, reporting live progress and cancelling on abort. */
export async function pollModelTask(host, mcp, taskId, label) {
  const pollTool = await mcp.findTool(["tripo_get_model_task"], /get_model_task$/i);
  if (!pollTool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_get_model_task.");
  for (let attempt = 0; ; attempt++) {
    const { data } = await mcp.callTool(pollTool, { task_id: taskId });
    const task = extractTaskObject(data);
    const state = normalizeStatus(task.status ?? task.state);
    const progress = typeof task.progress === "number" && Number.isFinite(task.progress) ? task.progress : undefined;
    if (progress !== undefined) {
      const pct = progress > 1 ? Math.min(100, Math.max(0, Math.round(progress))) : Math.min(100, Math.max(0, Math.round(progress * 100)));
      host.progress(`Tripo Studio: ${label} (${pct}%)`, pct / 100);
    } else {
      host.progress(`Tripo Studio: ${label}`);
    }
    if (state === "success") return data;
    if (state === "failed") {
      const reason = deepFindString(task, ["error_message", "error", "message", "failure_reason"]) ?? String(task.status ?? "failed");
      const err = new Error(`Tripo Studio ${label} failed: ${reason}`);
      err.terminal = true;
      throw err;
    }
    try {
      await wait(attempt < 4 ? POLL_INITIAL_MS : POLL_STEADY_MS, host.signal);
    } catch (abortErr) {
      const cancelTool = await mcp.findTool(["tripo_cancel_model_task"], /cancel_model_task/i).catch(() => undefined);
      if (cancelTool) await mcp.callTool(cancelTool, { task_id: taskId }).catch(() => {});
      throw abortErr;
    }
  }
}

/** Polls a Tripo Studio image preprocessing task (`tripo_get_image_task`) until terminal state. */
export async function pollImageTask(host, mcp, taskId, label) {
  const pollTool = await mcp.findTool(["tripo_get_image_task"], /get_image_task$/i);
  if (!pollTool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_get_image_task.");
  for (let attempt = 0; ; attempt++) {
    const { data } = await mcp.callTool(pollTool, { task_id: taskId });
    const task = extractTaskObject(data);
    const state = normalizeStatus(task.status ?? task.state);
    const progress = typeof task.progress === "number" && Number.isFinite(task.progress) ? task.progress : undefined;
    if (progress !== undefined) {
      const pct = progress > 1 ? Math.min(100, Math.max(0, Math.round(progress))) : Math.min(100, Math.max(0, Math.round(progress * 100)));
      host.progress(`Tripo Studio: ${label} (${pct}%)`, pct / 100);
    } else {
      host.progress(`Tripo Studio: ${label}`);
    }
    if (state === "success") return data;
    if (state === "failed") {
      const reason = deepFindString(task, ["error_message", "error", "message", "failure_reason"]) ?? String(task.status ?? "failed");
      const err = new Error(`Tripo Studio ${label} failed: ${reason}`);
      err.terminal = true;
      throw err;
    }
    await wait(attempt < 4 ? POLL_INITIAL_MS : POLL_STEADY_MS, host.signal);
  }
}

/** Runs a paid task with server-side `idempotency_key` + persistent local receipt so retries never double-charge. */
async function runTrackedTask(host, mcp, { key, label, kind = "model", submit, after }) {
  const receiptFile = storePath(host, RECEIPTS_DIR, key);
  const existing = await readJsonFile(receiptFile);
  let taskId;
  if (existing?.taskId && Date.now() - Date.parse(existing.createdAt ?? "") < RECEIPT_TTL_MS) {
    taskId = existing.taskId;
    host.progress(`Resuming Tripo Studio task ${taskId}`);
  }
  if (!taskId) {
    const submitted = await submit(key);
    taskId = deepFindString(submitted, ["task_id", "taskId"]);
    if (!taskId) {
      return after({ id: undefined, data: submitted });
    }
    await writeJsonFile(receiptFile, { taskId, createdAt: new Date().toISOString() }, 0o600).catch(() => {});
  }
  try {
    const done = kind === "image" ? await pollImageTask(host, mcp, taskId, label) : await pollModelTask(host, mcp, taskId, label);
    const result = await after({ id: taskId, data: done });
    await rm(receiptFile, { force: true }).catch(() => {});
    return result;
  } catch (cause) {
    if (cause?.terminal) await rm(receiptFile, { force: true }).catch(() => {});
    throw cause;
  }
}

/** Exports an owned Tripo Studio `source_model_id` in any supported format and downloads the resulting bytes. */
async function exportAndDownload(host, mcp, doneData, options = {}) {
  const format = String(options.format ?? "glb").toLowerCase();
  const modelId = extractModelId(doneData);
  if (!modelId) {
    if (format === "glb") {
      const fallbackUrl = deepFindString(doneData, ["download_url", "downloadUrl", "glb_url"]);
      if (fallbackUrl && /^https?:\/\//i.test(fallbackUrl)) return { bytes: await downloadVerifiedGlb(host, fallbackUrl), ext: "glb" };
    }
    throw new Error("Tripo Studio finished the task without returning a model ID.");
  }

  const exportTool = await mcp.findTool(["tripo_export_model"], /export_model/i);
  if (!exportTool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_export_model.");

  const exportArgs = {
    source_model_id: modelId,
    format,
  };
  if (options.name) exportArgs.name = options.name;
  if (options.animations?.length && ["glb", "fbx", "usdz"].includes(format)) exportArgs.animations = options.animations;
  if (options.orientation && EXPORT_ORIENTATIONS.includes(options.orientation)) exportArgs.export_orientation = options.orientation;
  if (options.textureSize && EXPORT_TEXTURE_SIZES.includes(options.textureSize)) exportArgs.texture_size = options.textureSize;
  if (options.packUv !== undefined) exportArgs.pack_uv = Boolean(options.packUv);
  if (format === "fbx") {
    exportArgs.texture_packaging = options.texturePackaging ?? "embedded";
    if (options.fbxPreset && FBX_PRESETS.includes(options.fbxPreset)) exportArgs.fbx_preset = options.fbxPreset;
  } else if (format === "obj") {
    const pkg = options.texturePackaging ?? "zip";
    exportArgs.texture_packaging = pkg;
    if (pkg === "embedded" || options.exportVertexColors) exportArgs.export_vertex_colors = true;
  }

  host.progress(`Exporting ${format.toUpperCase()} from Tripo Studio`);
  const exportKey = sha256(canonical({ entry: "export", ...exportArgs }));
  const exported = await mcp.callTool(exportTool, {
    idempotency_key: exportKey,
    ...exportArgs,
  });

  let exportData = exported.data;
  const exportTaskId = deepFindString(exportData, ["task_id", "taskId"]);
  if (exportTaskId && normalizeStatus(extractTaskObject(exportData).status) !== "success") {
    exportData = await pollModelTask(host, mcp, exportTaskId, `exporting ${format.toUpperCase()}`);
  }

  const exportId = deepFindString(exportData, ["export_id", "exportId"]);
  let downloadUrl = deepFindString(exportData, ["download_url", "downloadUrl"]);
  if (!downloadUrl && exportId) {
    const getExportTool = await mcp.findTool(["tripo_get_model_export"], /get_model_export/i);
    if (getExportTool) {
      const fetched = await mcp.callTool(getExportTool, { export_id: exportId });
      downloadUrl = deepFindString(fetched.data, ["download_url", "downloadUrl"]);
    }
  }
  if (!downloadUrl || !/^https?:\/\//i.test(downloadUrl)) {
    throw new Error(`Tripo Studio export for model ${modelId} did not return a download URL.`);
  }

  if (format === "glb") {
    return { bytes: await downloadVerifiedGlb(host, downloadUrl), ext: "glb", modelId };
  }
  host.progress(`Downloading ${format.toUpperCase()} from Tripo Studio`);
  const res = await host.fetch(downloadUrl, { timeoutMs: 120_000, retries: 3 });
  if (!res.ok) throw new Error(`Could not download Tripo Studio export (HTTP ${res.status}).`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!bytes.length) throw new Error("Downloaded export file from Tripo Studio is empty.");
  const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  const ext = isZip || (format === "obj" && exportArgs.texture_packaging === "zip") ? "zip" : format;
  return { bytes, ext, modelId };
}

async function exportAndDownloadGlb(host, mcp, doneData, { animations } = {}) {
  const { bytes } = await exportAndDownload(host, mcp, doneData, { format: "glb", animations });
  return bytes;
}

async function downloadVerifiedGlb(host, url) {
  host.progress("Downloading GLB from Tripo Studio");
  const res = await host.fetch(url, { timeoutMs: 120_000, retries: 3 });
  if (!res.ok) throw new Error(`Could not download Tripo Studio model (HTTP ${res.status}).`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length < 12 || bytes.subarray(0, 4).toString("ascii") !== "glTF") {
    throw new Error("Downloaded file from Tripo Studio is not a valid binary GLB.");
  }
  return bytes;
}

async function downloadImageAssets(host, mcp, imageIds, prefix) {
  const getImgTool = await mcp.findTool(["tripo_get_image_asset"], /get_image_asset$/i);
  if (!getImgTool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_get_image_asset.");
  const results = [];
  for (let i = 0; i < imageIds.length; i++) {
    const imageId = imageIds[i];
    const { data } = await mcp.callTool(getImgTool, { image_id: imageId });
    const asset = isRecord(data?.image) ? data.image : isRecord(data?.asset) ? data.asset : data;
    const downloadUrl = deepFindString(asset, ["download_url", "downloadUrl", "preview_url", "previewUrl", "url"]);
    if (!downloadUrl || !/^https?:\/\//i.test(downloadUrl)) {
      throw new Error(`Tripo Studio image asset ${imageId} did not return a download URL.`);
    }
    const viewLabel = deepFindString(asset, ["result_key", "resultKey", "view"]) ?? String(i + 1);
    host.progress(`Downloading image ${i + 1}/${imageIds.length} (${viewLabel})`);
    const res = await host.fetch(downloadUrl, { timeoutMs: 60_000, retries: 3 });
    if (!res.ok) throw new Error(`Failed downloading Tripo Studio image ${imageId} (HTTP ${res.status}).`);
    const bytes = Buffer.from(await res.arrayBuffer());
    const { ext } = detectImageType(bytes, `Tripo image ${imageId}`);
    const safeLabel = viewLabel.toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
    const fileName = `${prefix}-${safeLabel}-${Date.now()}-${i}.${ext}`;
    const savedPath = await host.save(fileName, bytes);
    results.push({
      imageId,
      view: viewLabel.toLowerCase(),
      fileName,
      path: projectRelPath(host, savedPath, fileName),
    });
  }
  return results;
}

function resolveTextureQuality(raw) {
  return TEXTURE_QUALITY_MAP[raw ?? "2K"] ?? "standard";
}

function resolveTextureMode(raw, isHd) {
  if (!isHd || !raw || raw === "3.5" || raw === "default") return undefined;
  if (raw === "traditional" || raw === "native") return raw;
  return undefined;
}

function resolveFaceBounds(spec, quad, geometryQuality) {
  if (quad && spec.quadFaces) return spec.quadFaces;
  if (geometryQuality === "detailed" && spec.detailedFaces) return spec.detailedFaces;
  return spec.faces;
}

async function resolveSourceModelId(host, mcp, input, uploadLabel = "Uploading GLB to Tripo Studio") {
  if (input.modelId) return input.modelId;
  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  if (!sourceGlb) throw new Error("Provide a .glb file in the project or a Tripo Studio modelId.");
  host.progress(uploadLabel);
  return uploadAndImportModel(host, mcp, sourceGlb);
}

/** Generates a 3D model from text, 1 picture, or up to 4 multi-view pictures onto Canvas or Studio panel. */
export async function generateModel(host, input) {
  const rawId = input.model ?? "v3.5-20261108";
  const id = MODEL_ALIASES[rawId] ?? rawId;
  const spec = MODELS[id];
  if (!spec) throw new Error(`Tripo Studio has no model ${rawId}; available: ${Object.keys(MODELS).join(", ")}`);

  const isHd = spec.family === "hd";
  const generateParts = isHd && Boolean(input.generateParts);
  const segmentationGranularity = generateParts ? (input.segmentationGranularity ?? "balanced") : undefined;
  const texture = generateParts ? false : (input.texture ?? true);
  const quad = spec.quadAllowed ? (input.quad ?? spec.defaultQuad ?? false) : undefined;
  const geometryQuality =
    spec.geometryQualityAllowed && !quad && (input.geometryQuality === "standard" || input.geometryQuality === "detailed")
      ? input.geometryQuality
      : undefined;

  let faces;
  if (typeof input.faces === "number" && Number.isFinite(input.faces)) {
    const [minFaces, maxFaces] = resolveFaceBounds(spec, Boolean(quad), geometryQuality);
    if (input.faces < minFaces || input.faces > maxFaces) {
      throw new Error(`${spec.title} supports ${minFaces.toLocaleString("en-US")} to ${maxFaces.toLocaleString("en-US")} faces for these settings.`);
    }
    faces = Math.round(input.faces);
  }

  const textureMode = texture ? resolveTextureMode(input.textureMode, isHd) : undefined;
  const rawQuality = texture ? resolveTextureQuality(input.textureResolution) : undefined;
  // Tripo Studio invariant: texture_mode=native only supports standard (2K).
  const textureQuality = texture ? (textureMode === "native" ? "standard" : rawQuality) : undefined;
  const pbr = texture ? Boolean(input.pbr ?? false) : undefined;
  const delight = texture && input.delight !== undefined ? Boolean(input.delight) : undefined;
  const symmetry = spec.symmetryAllowed && input.symmetry !== undefined ? Boolean(input.symmetry) : undefined;
  const negativePrompt = isHd && typeof input.negativePrompt === "string" && input.negativePrompt.trim() ? input.negativePrompt.trim() : undefined;

  // Support either explicit view fields (front/left/back/right) OR positional images[] (1 = single, 2..4 = front/left/back/right).
  const namedViews = {};
  for (const v of VIEWS) {
    if (typeof input[v] === "string" && input[v].trim()) namedViews[v] = input[v].trim();
  }
  const hasNamedViews = Object.keys(namedViews).length > 0;
  const images = hasNamedViews ? [] : (input.images ?? []).filter((each) => typeof each === "string" && each.trim());
  const prompt = input.prompt?.trim();
  if (!hasNamedViews && !images.length && !prompt) throw new Error("Provide a prompt, an image, or multi-view images.");
  if (hasNamedViews && !namedViews.front) throw new Error("Multi-view generation requires a front view image.");

  const viewPictures = {};
  if (hasNamedViews) {
    for (const [view, file] of Object.entries(namedViews)) {
      viewPictures[view] = await readProjectPicture(host, file);
    }
  } else {
    for (let i = 0; i < images.length; i++) {
      viewPictures[VIEWS[i]] = await readProjectPicture(host, images[i]);
    }
  }
  const viewEntries = Object.entries(viewPictures);
  const mode = viewEntries.length === 0 ? "text" : viewEntries.length === 1 ? "image" : "multiview";

  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(
    canonical({
      project: host.project ?? "",
      entry: "model",
      model: id,
      faces,
      geometryQuality,
      texture,
      textureMode,
      textureQuality,
      pbr,
      delight,
      quad,
      symmetry,
      generateParts,
      segmentationGranularity,
      negativePrompt,
      ...(viewEntries.length
        ? { views: Object.fromEntries(viewEntries.map(([v, p]) => [v, { type: p.contentType, sha256: p.sha256 }])) }
        : { prompt }),
    }),
  );

  return runTrackedTask(host, mcp, {
    key,
    label: `generating ${spec.title}`,
    submit: async (idempotencyKey) => {
      const uploadedViews = {};
      for (let i = 0; i < viewEntries.length; i++) {
        const [view, picture] = viewEntries[i];
        host.progress(viewEntries.length > 1 ? `Uploading ${view} view (${i + 1}/${viewEntries.length})` : "Uploading image to Tripo Studio");
        uploadedViews[view] = await uploadPicture(host, mcp, picture);
      }

      const tool =
        mode === "text"
          ? await mcp.findTool(["tripo_text_to_model"], /text_to_model/i)
          : mode === "image"
            ? await mcp.findTool(["tripo_image_to_model"], /image_to_model/i)
            : await mcp.findTool(["tripo_multiview_to_model"], /multiview_to_model/i);
      if (!tool) throw new Error(`Connected Tripo Studio MCP server does not expose a ${mode}-to-3D tool.`);

      const commonArgs = [
        [["idempotency_key"], idempotencyKey],
        [["family"], spec.family],
        [["model_version"], id],
        [["texture"], texture],
        ...(faces !== undefined ? [[["face_limit"], faces]] : []),
        ...(geometryQuality ? [[["geometry_quality"], geometryQuality]] : []),
        ...(texture ? [[["pbr"], pbr], [["texture_quality"], textureQuality]] : []),
        ...(texture && textureMode ? [[["texture_mode"], textureMode]] : []),
        ...(texture && delight !== undefined ? [[["delight"], delight]] : []),
        ...(quad !== undefined ? [[["quad"], quad]] : []),
        ...(symmetry !== undefined ? [[["symmetry"], symmetry]] : []),
        ...(generateParts ? [[["generate_parts"], true], [["segmentation_granularity"], segmentationGranularity]] : []),
      ];

      let modeArgs;
      if (mode === "text") {
        modeArgs = [[["prompt_text"], prompt], ...(negativePrompt ? [[["negative_prompt"], negativePrompt]] : [])];
      } else if (mode === "image") {
        const firstKey = Object.values(uploadedViews)[0];
        modeArgs = [[["image_key"], firstKey]];
      } else {
        modeArgs = Object.entries(uploadedViews).map(([view, objectKey]) => [[view], objectKey]);
      }

      host.progress(`Submitting to Tripo Studio (${spec.title})`);
      const { data } = await mcp.callTool(tool, adaptArguments(tool, [...commonArgs, ...modeArgs]));
      return data;
    },
    after: async (done) => {
      const bytes = await exportAndDownloadGlb(host, mcp, done.data);
      const fileName = `tripo-studio-${id.toLowerCase()}-${Date.now()}.glb`;
      const savedPath = await host.save(fileName, bytes);
      const modelId = extractModelId(done.data);
      const relPath = projectRelPath(host, savedPath, fileName);
      return {
        text: `Generated with ${spec.title} (Tripo Studio credits)${idNote(modelId)}:`,
        data: {
          model: id,
          mode,
          path: relPath,
          ...(done.id ? { task: done.id } : {}),
          ...(modelId ? { modelId } : {}),
        },
      };
    },
  });
}

/** Generates front, left, right, and back views from one project image (`tripo_generate_multiview_images`). */
export async function generateMultiviewImages(host, input) {
  if (!input.file) throw new Error("Provide a source image file in the project.");
  const picture = await readProjectPicture(host, input.file);
  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(canonical({ project: host.project ?? "", entry: "multiview-images", sha256: picture.sha256 }));

  return runTrackedTask(host, mcp, {
    key,
    kind: "image",
    label: "generating 4-view turnaround",
    submit: async (idempotencyKey) => {
      const tool = await mcp.findTool(["tripo_generate_multiview_images"], /generate_multiview_images/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_generate_multiview_images.");
      host.progress("Uploading image to Tripo Studio");
      const imageKey = await uploadPicture(host, mcp, picture);
      host.progress("Generating front, left, back, and right views");
      const { data } = await mcp.callTool(tool, {
        idempotency_key: idempotencyKey,
        image_key: imageKey,
      });
      return data;
    },
    after: async (done) => {
      const imageIds = extractImageIds(done.data);
      if (!imageIds.length) throw new Error("Tripo Studio did not return any generated multi-view images.");
      const views = await downloadImageAssets(host, mcp, imageIds, "tripo-view");
      const viewMap = {};
      for (const item of views) {
        if (VIEWS.includes(item.view)) viewMap[item.view] = item.path;
      }
      return {
        text: `Generated ${views.length} views with Tripo Studio:\n${views.map((v) => `- ${v.view}: ${v.path}`).join("\n")}`,
        data: { views, viewMap, ...(done.id ? { task: done.id } : {}) },
      };
    },
  });
}

/** Splits a multi-subject or composite image into individual images (`tripo_split_image`). */
export async function splitImage(host, input) {
  if (!input.file) throw new Error("Provide a source image file in the project.");
  const picture = await readProjectPicture(host, input.file);
  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(canonical({ project: host.project ?? "", entry: "split-image", sha256: picture.sha256 }));

  return runTrackedTask(host, mcp, {
    key,
    kind: "image",
    label: "splitting image",
    submit: async (idempotencyKey) => {
      const tool = await mcp.findTool(["tripo_split_image"], /split_image/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_split_image.");
      host.progress("Uploading image to Tripo Studio");
      const resourceKey = await uploadPicture(host, mcp, picture);
      host.progress("Splitting image into separate views/subjects");
      const { data } = await mcp.callTool(tool, {
        idempotency_key: idempotencyKey,
        resource_key: resourceKey,
      });
      return data;
    },
    after: async (done) => {
      const imageIds = extractImageIds(done.data);
      if (!imageIds.length) throw new Error("Tripo Studio split_image did not return any split images.");
      const images = await downloadImageAssets(host, mcp, imageIds, "tripo-split");
      return {
        text: `Split into ${images.length} images with Tripo Studio:\n${images.map((img, i) => `- ${i + 1}: ${img.path}`).join("\n")}`,
        data: { images, ...(done.id ? { task: done.id } : {}) },
      };
    },
  });
}

/** Upscales a project image via `tripo_upscale_image`. */
export async function upscaleImage(host, input) {
  if (!input.file) throw new Error("Provide a source image file in the project.");
  const picture = await readProjectPicture(host, input.file);
  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(canonical({ project: host.project ?? "", entry: "upscale-image", sha256: picture.sha256 }));

  return runTrackedTask(host, mcp, {
    key,
    kind: "image",
    label: "upscaling image",
    submit: async (idempotencyKey) => {
      const tool = await mcp.findTool(["tripo_upscale_image"], /upscale_image/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_upscale_image.");
      host.progress("Uploading image to Tripo Studio");
      const resourceKey = await uploadPicture(host, mcp, picture);
      host.progress("Upscaling image");
      const { data } = await mcp.callTool(tool, {
        idempotency_key: idempotencyKey,
        resource_key: resourceKey,
      });
      return data;
    },
    after: async (done) => {
      const imageIds = extractImageIds(done.data);
      if (!imageIds.length) throw new Error("Tripo Studio upscale_image did not return an image.");
      const images = await downloadImageAssets(host, mcp, imageIds, "tripo-upscaled");
      return {
        text: `Upscaled image with Tripo Studio (${images[0]?.path ?? ""}):`,
        data: { image: images[0], images, ...(done.id ? { task: done.id } : {}) },
      };
    },
  });
}

/** Retextures an existing project GLB or Studio modelId (text, 1 image, or multi-view), with full Texture 4.0/PBR options. */
export async function retextureModel(host, input) {
  const prompt = input.prompt?.trim();
  const singleImage = input.image?.trim();
  const namedViews = {};
  for (const v of VIEWS) {
    if (typeof input[v] === "string" && input[v].trim()) namedViews[v] = input[v].trim();
  }
  const hasMultiView = Object.keys(namedViews).length > 0;
  const inputModes = [Boolean(prompt), Boolean(singleImage), hasMultiView].filter(Boolean).length;
  if (inputModes !== 1) {
    throw new Error("Provide exactly one of: prompt, image, or multi-view images (front + at least one other view).");
  }
  if (hasMultiView && (!namedViews.front || Object.keys(namedViews).length < 2)) {
    throw new Error("Multi-view texturing requires front and at least one other view.");
  }

  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  if (!sourceGlb && !input.modelId) throw new Error("Provide a .glb file in the project or a Tripo Studio modelId.");

  const singlePicture = singleImage ? await readProjectPicture(host, singleImage) : undefined;
  const viewPictures = {};
  for (const [view, file] of Object.entries(namedViews)) {
    viewPictures[view] = await readProjectPicture(host, file);
  }
  const stylePicture = input.styleImage?.trim() ? await readProjectPicture(host, input.styleImage.trim()) : undefined;

  const pbr = Boolean(input.pbr ?? false);
  const delight = Boolean(input.delight ?? false);
  const textureMode = resolveTextureMode(input.textureMode, true);
  const textureQuality = textureMode === "native" ? "standard" : resolveTextureQuality(input.textureResolution);
  const textureAlignment =
    input.textureAlignment === "original_image" || input.textureAlignment === "geometry" ? input.textureAlignment : undefined;
  const partNames = Array.isArray(input.partNames) && input.partNames.length ? input.partNames : undefined;
  const textureSeed = typeof input.textureSeed === "number" && Number.isInteger(input.textureSeed) ? input.textureSeed : undefined;

  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(
    canonical({
      project: host.project ?? "",
      entry: "retexture",
      source: input.modelId ? { modelId: input.modelId } : { sha256: sourceGlb.sha256 },
      textureMode,
      textureQuality,
      delight,
      textureAlignment,
      partNames,
      textureSeed,
      ...(stylePicture ? { style: stylePicture.sha256 } : {}),
      ...(singlePicture
        ? { image: singlePicture.sha256 }
        : hasMultiView
          ? { views: Object.fromEntries(Object.entries(viewPictures).map(([v, p]) => [v, p.sha256])) }
          : { prompt }),
    }),
  );

  const textured = await runTrackedTask(host, mcp, {
    key,
    label: "retexturing model",
    submit: async (idempotencyKey) => {
      const tool = await mcp.findTool(["tripo_texture_model"], /texture_model/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_texture_model.");
      const sourceModelId = input.modelId ?? (host.progress("Uploading GLB to Tripo Studio"), await uploadAndImportModel(host, mcp, sourceGlb));

      const args = {
        idempotency_key: idempotencyKey,
        source_model_id: sourceModelId,
        texture_quality: textureQuality,
        delight,
        ...(textureMode ? { texture_mode: textureMode } : {}),
        ...(textureAlignment ? { texture_alignment: textureAlignment } : {}),
        ...(partNames ? { part_names: partNames } : {}),
        ...(textureSeed !== undefined ? { texture_seed: textureSeed } : {}),
      };

      if (prompt) {
        args.prompt_text = prompt;
      } else if (singlePicture) {
        host.progress("Uploading reference image");
        args.image_key = await uploadPicture(host, mcp, singlePicture);
      } else {
        args.images = {};
        for (const [view, pic] of Object.entries(viewPictures)) {
          host.progress(`Uploading ${view} texture view`);
          args.images[view] = await uploadPicture(host, mcp, pic);
        }
      }

      if (stylePicture) {
        host.progress("Uploading style reference image");
        args.style_image_key = await uploadPicture(host, mcp, stylePicture);
      }

      host.progress("Submitting retexture task");
      const { data } = await mcp.callTool(tool, args);
      return data;
    },
    after: async (done) => done,
  });

  let finalData = textured.data;
  if (pbr) {
    const texturedModelId = extractModelId(finalData);
    const pbrTool = texturedModelId ? await mcp.findTool(["tripo_generate_pbr"], /generate_pbr/i) : undefined;
    if (pbrTool && texturedModelId) {
      const pbrKey = sha256(canonical({ project: host.project ?? "", entry: "pbr", sourceModelId: texturedModelId }));
      finalData = await runTrackedTask(host, mcp, {
        key: pbrKey,
        label: "generating PBR maps",
        submit: async (idempotencyKey) => {
          const { data } = await mcp.callTool(pbrTool, {
            idempotency_key: idempotencyKey,
            source_model_id: texturedModelId,
          });
          return data;
        },
        after: async (done) => done.data,
      });
    }
  }

  const bytes = await exportAndDownloadGlb(host, mcp, finalData);
  const fileName = `tripo-studio-retexture-${Date.now()}.glb`;
  const savedPath = await host.save(fileName, bytes);
  const modelId = extractModelId(finalData);
  return {
    text: `Retextured with Tripo Studio${pbr ? " (with PBR)" : ""}${idNote(modelId)}:`,
    data: {
      path: projectRelPath(host, savedPath, fileName),
      ...(textured.id ? { task: textured.id } : {}),
      ...(modelId ? { modelId } : {}),
    },
  };
}

/** Upscales a model's textures to 4K (`detailed`) or 8K (`extreme`) via `tripo_texture_upscale`. */
export async function upscaleTexture(host, input) {
  const quality = input.textureResolution === "8K" || input.textureResolution === "extreme" ? "extreme" : "detailed";
  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  if (!sourceGlb && !input.modelId) throw new Error("Provide a .glb file in the project or a Tripo Studio modelId.");

  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(canonical({ project: host.project ?? "", entry: "upscale-texture", source: input.modelId ?? sourceGlb.sha256, quality }));

  return runTrackedTask(host, mcp, {
    key,
    label: `upscaling textures (${quality === "extreme" ? "8K" : "4K"})`,
    submit: async (idempotencyKey) => {
      const tool = await mcp.findTool(["tripo_texture_upscale"], /texture_upscale/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_texture_upscale.");
      const sourceModelId = input.modelId ?? (host.progress("Uploading GLB to Tripo Studio"), await uploadAndImportModel(host, mcp, sourceGlb));
      const { data } = await mcp.callTool(tool, {
        idempotency_key: idempotencyKey,
        source_model_id: sourceModelId,
        texture_quality: quality,
      });
      return data;
    },
    after: async (done) => {
      const bytes = await exportAndDownloadGlb(host, mcp, done.data);
      const fileName = `tripo-studio-tex-${quality === "extreme" ? "8k" : "4k"}-${Date.now()}.glb`;
      const savedPath = await host.save(fileName, bytes);
      const modelId = extractModelId(done.data);
      return {
        text: `Upscaled textures to ${quality === "extreme" ? "8K" : "4K"} with Tripo Studio${idNote(modelId)}:`,
        data: { path: projectRelPath(host, savedPath, fileName), quality, ...(done.id ? { task: done.id } : {}), ...(modelId ? { modelId } : {}) },
      };
    },
  });
}

/** Generates standalone PBR maps (`tripo_generate_pbr`) for a textured model. */
export async function generatePbr(host, input) {
  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  if (!sourceGlb && !input.modelId) throw new Error("Provide a .glb file in the project or a Tripo Studio modelId.");

  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(canonical({ project: host.project ?? "", entry: "generate-pbr", source: input.modelId ?? sourceGlb.sha256 }));

  return runTrackedTask(host, mcp, {
    key,
    label: "generating PBR materials",
    submit: async (idempotencyKey) => {
      const tool = await mcp.findTool(["tripo_generate_pbr"], /generate_pbr/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_generate_pbr.");
      const sourceModelId = input.modelId ?? (host.progress("Uploading GLB to Tripo Studio"), await uploadAndImportModel(host, mcp, sourceGlb));
      const { data } = await mcp.callTool(tool, {
        idempotency_key: idempotencyKey,
        source_model_id: sourceModelId,
      });
      return data;
    },
    after: async (done) => {
      const bytes = await exportAndDownloadGlb(host, mcp, done.data);
      const fileName = `tripo-studio-pbr-${Date.now()}.glb`;
      const savedPath = await host.save(fileName, bytes);
      const modelId = extractModelId(done.data);
      return {
        text: `Generated PBR materials with Tripo Studio${idNote(modelId)}:`,
        data: { path: projectRelPath(host, savedPath, fileName), ...(done.id ? { task: done.id } : {}), ...(modelId ? { modelId } : {}) },
      };
    },
  });
}

/** Unwraps UVs for a model (`tripo_uv_unwrap`). */
export async function uvUnwrap(host, input) {
  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  if (!sourceGlb && !input.modelId) throw new Error("Provide a .glb file in the project or a Tripo Studio modelId.");

  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(canonical({ project: host.project ?? "", entry: "uv-unwrap", source: input.modelId ?? sourceGlb.sha256 }));

  return runTrackedTask(host, mcp, {
    key,
    label: "unwrapping UVs",
    submit: async (idempotencyKey) => {
      const tool = await mcp.findTool(["tripo_uv_unwrap"], /uv_unwrap/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_uv_unwrap.");
      const sourceModelId = input.modelId ?? (host.progress("Uploading GLB to Tripo Studio"), await uploadAndImportModel(host, mcp, sourceGlb));
      const { data } = await mcp.callTool(tool, {
        idempotency_key: idempotencyKey,
        source_model_id: sourceModelId,
      });
      return data;
    },
    after: async (done) => {
      const bytes = await exportAndDownloadGlb(host, mcp, done.data);
      const fileName = `tripo-studio-uv-${Date.now()}.glb`;
      const savedPath = await host.save(fileName, bytes);
      const modelId = extractModelId(done.data);
      return {
        text: `Unwrapped UVs with Tripo Studio${idNote(modelId)}:`,
        data: { path: projectRelPath(host, savedPath, fileName), ...(done.id ? { task: done.id } : {}), ...(modelId ? { modelId } : {}) },
      };
    },
  });
}

/** Optimizes a project GLB or Studio modelId into a game-ready low-poly mesh via `tripo_smart_low_poly_model`. */
export async function lowpolyModel(host, input) {
  const quad = Boolean(input.quad ?? false);
  const rawModel = input.model ?? input.version;
  const version = rawModel ? (LOWPOLY_VERSION_MAP[rawModel] ?? rawModel) : undefined;
  const maxFaces = quad ? (version === "P-v4.0-20261209" ? 25_000 : 10_000) : 20_000;
  const faces = input.faces ?? 4_000;
  if (faces < 500 || faces > maxFaces) {
    throw new Error(`Smart Low-Poly supports 500 to ${maxFaces.toLocaleString("en-US")} ${quad ? "quad" : "triangle"} faces for this version.`);
  }
  const smartUv = Boolean(input.smartUv ?? false);
  const bake = input.bake ?? true;
  const partNames = Array.isArray(input.partNames) && input.partNames.length ? input.partNames : undefined;
  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  if (!sourceGlb && !input.modelId) throw new Error("Provide a .glb file in the project or a Tripo Studio modelId.");

  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(
    canonical({
      project: host.project ?? "",
      entry: "lowpoly",
      source: input.modelId ? { modelId: input.modelId } : { sha256: sourceGlb.sha256 },
      faces,
      quad,
      bake,
      smartUv,
      version,
      partNames,
    }),
  );

  return runTrackedTask(host, mcp, {
    key,
    label: "optimizing low-poly mesh",
    submit: async (idempotencyKey) => {
      const tool = await mcp.findTool(["tripo_smart_low_poly_model"], /smart_low_poly_model/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_smart_low_poly_model.");
      const sourceModelId = input.modelId ?? (host.progress("Uploading GLB to Tripo Studio"), await uploadAndImportModel(host, mcp, sourceGlb));
      host.progress("Submitting Smart Low-Poly task");
      const { data } = await mcp.callTool(tool, {
        idempotency_key: idempotencyKey,
        source_model_id: sourceModelId,
        face_limit: faces,
        quad,
        do_bake: bake,
        ...(smartUv ? { smart_uv: true } : {}),
        ...(version ? { model_version: version } : {}),
        ...(partNames ? { part_names: partNames } : {}),
      });
      return data;
    },
    after: async (done) => {
      const bytes = await exportAndDownloadGlb(host, mcp, done.data);
      const fileName = `tripo-studio-lowpoly-${Date.now()}.glb`;
      const savedPath = await host.save(fileName, bytes);
      const modelId = extractModelId(done.data);
      return {
        text: `Optimized to ~${faces.toLocaleString("en-US")} ${quad ? "quad" : "triangle"} faces with Tripo Studio${idNote(modelId)}:`,
        data: {
          path: projectRelPath(host, savedPath, fileName),
          faces,
          quad,
          ...(version ? { version } : {}),
          ...(done.id ? { task: done.id } : {}),
          ...(modelId ? { modelId } : {}),
        },
      };
    },
  });
}

/** Remeshes an untextured whole model via `tripo_remesh_model` (500–50,000 faces, triangle or quad). */
export async function remeshModel(host, input) {
  const faces = input.faces ?? 10_000;
  const quad = Boolean(input.quad ?? false);
  if (faces < 500 || faces > 50_000) throw new Error("Remesh supports 500 to 50,000 faces.");
  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  if (!sourceGlb && !input.modelId) throw new Error("Provide a .glb file in the project or a Tripo Studio modelId.");

  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(canonical({ project: host.project ?? "", entry: "remesh", source: input.modelId ?? sourceGlb.sha256, faces, quad }));

  return runTrackedTask(host, mcp, {
    key,
    label: "remeshing model",
    submit: async (idempotencyKey) => {
      const tool = await mcp.findTool(["tripo_remesh_model"], /remesh_model/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_remesh_model.");
      const sourceModelId = input.modelId ?? (host.progress("Uploading GLB to Tripo Studio"), await uploadAndImportModel(host, mcp, sourceGlb));
      const { data } = await mcp.callTool(tool, {
        idempotency_key: idempotencyKey,
        source_model_id: sourceModelId,
        face_limit: faces,
        quad,
      });
      return data;
    },
    after: async (done) => {
      const bytes = await exportAndDownloadGlb(host, mcp, done.data);
      const fileName = `tripo-studio-remesh-${Date.now()}.glb`;
      const savedPath = await host.save(fileName, bytes);
      const modelId = extractModelId(done.data);
      return {
        text: `Remeshed to ~${faces.toLocaleString("en-US")} ${quad ? "quad" : "triangle"} faces with Tripo Studio${idNote(modelId)}:`,
        data: { path: projectRelPath(host, savedPath, fileName), faces, quad, ...(done.id ? { task: done.id } : {}), ...(modelId ? { modelId } : {}) },
      };
    },
  });
}

/** Segments a model into named parts (`tripo_segment_model`) and fetches authoritative `part_names`. */
export async function segmentModel(host, input) {
  const granularity = SEGMENTATION_GRANULARITIES.includes(input.granularity) ? input.granularity : "balanced";
  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  if (!sourceGlb && !input.modelId) throw new Error("Provide a .glb file in the project or a Tripo Studio modelId.");

  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(canonical({ project: host.project ?? "", entry: "segment", source: input.modelId ?? sourceGlb.sha256, granularity }));

  return runTrackedTask(host, mcp, {
    key,
    label: `segmenting parts (${granularity})`,
    submit: async (idempotencyKey) => {
      const tool = await mcp.findTool(["tripo_segment_model"], /segment_model/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_segment_model.");
      const sourceModelId = input.modelId ?? (host.progress("Uploading GLB to Tripo Studio"), await uploadAndImportModel(host, mcp, sourceGlb));
      const { data } = await mcp.callTool(tool, {
        idempotency_key: idempotencyKey,
        source_model_id: sourceModelId,
        segmentation_granularity: granularity,
      });
      return data;
    },
    after: async (done) => {
      const modelId = extractModelId(done.data);
      let partNames = [];
      if (modelId) {
        const assetTool = await mcp.findTool(["tripo_get_model_asset"], /get_model_asset$/i).catch(() => undefined);
        if (assetTool) {
          const assetRes = await mcp.callTool(assetTool, { model_id: modelId }).catch(() => null);
          partNames = deepFindStrings(assetRes?.data, ["part_names", "partNames"]);
        }
      }
      const bytes = await exportAndDownloadGlb(host, mcp, done.data);
      const fileName = `tripo-studio-segmented-${Date.now()}.glb`;
      const savedPath = await host.save(fileName, bytes);
      return {
        text: `Segmented into ${partNames.length ? `${partNames.length} parts (${partNames.join(", ")})` : "parts"} with Tripo Studio${idNote(modelId)}:`,
        data: {
          path: projectRelPath(host, savedPath, fileName),
          granularity,
          partNames,
          ...(done.id ? { task: done.id } : {}),
          ...(modelId ? { modelId } : {}),
        },
      };
    },
  });
}

/** Completes missing internal geometry on segmented model parts (`tripo_complete_model`). */
export async function completeModel(host, input) {
  const partNames = Array.isArray(input.partNames) && input.partNames.length ? input.partNames : undefined;
  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  if (!sourceGlb && !input.modelId) throw new Error("Provide a segmented Tripo Studio modelId or .glb file.");

  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(canonical({ project: host.project ?? "", entry: "complete", source: input.modelId ?? sourceGlb.sha256, partNames }));

  return runTrackedTask(host, mcp, {
    key,
    label: "completing segmented parts",
    submit: async (idempotencyKey) => {
      const tool = await mcp.findTool(["tripo_complete_model"], /complete_model/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_complete_model.");
      const sourceModelId = input.modelId ?? (host.progress("Uploading GLB to Tripo Studio"), await uploadAndImportModel(host, mcp, sourceGlb));
      const { data } = await mcp.callTool(tool, {
        idempotency_key: idempotencyKey,
        source_model_id: sourceModelId,
        ...(partNames ? { part_names: partNames } : {}),
      });
      return data;
    },
    after: async (done) => {
      const bytes = await exportAndDownloadGlb(host, mcp, done.data);
      const fileName = `tripo-studio-completed-${Date.now()}.glb`;
      const savedPath = await host.save(fileName, bytes);
      const modelId = extractModelId(done.data);
      return {
        text: `Completed segmented parts with Tripo Studio${idNote(modelId)}:`,
        data: {
          path: projectRelPath(host, savedPath, fileName),
          ...(partNames ? { partNames } : {}),
          ...(done.id ? { task: done.id } : {}),
          ...(modelId ? { modelId } : {}),
        },
      };
    },
  });
}

async function ensureRiggedModel(host, mcp, input, sourceGlb) {
  const topology = input.topology ?? "biped";
  const spec = input.spec ?? "tripo";
  const rigHash = sha256(canonical({ source: input.modelId ?? sourceGlb.sha256, topology, spec }));
  const rigFile = storePath(host, RIGS_DIR, rigHash);
  const cachedRig = await readJsonFile(rigFile);

  if (cachedRig?.modelId && Date.now() - Date.parse(cachedRig.createdAt ?? "") < RIG_MAX_AGE_MS) {
    return { riggedModelId: cachedRig.modelId, reusedRig: true };
  }

  const rigKey = sha256(canonical({ project: host.project ?? "", entry: "rig", rigHash }));
  const riggedModelId = await runTrackedTask(host, mcp, {
    key: rigKey,
    label: "rigging character",
    submit: async (idempotencyKey) => {
      const rigTool = await mcp.findTool(["tripo_rig_model"], /rig_model/i);
      if (!rigTool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_rig_model.");
      const sourceModelId = input.modelId ?? (host.progress("Uploading character GLB to Tripo Studio"), await uploadAndImportModel(host, mcp, sourceGlb));
      host.progress("Submitting rig task");
      const { data } = await mcp.callTool(rigTool, {
        idempotency_key: idempotencyKey,
        source_model_id: sourceModelId,
        topology,
        spec,
      });
      return data;
    },
    after: async (done) => {
      const modelId = extractModelId(done.data);
      if (!modelId) throw new Error("Tripo Studio rig task did not return a rigged model ID.");
      await writeJsonFile(rigFile, { modelId, createdAt: new Date().toISOString() }, 0o600).catch(() => {});
      return modelId;
    },
  });
  return { riggedModelId, reusedRig: false };
}

/** Rigs a character model without animation and exports the rigged GLB. */
export async function rigModel(host, input) {
  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  if (!sourceGlb && !input.modelId) throw new Error("Provide a .glb character model in the project or a Tripo Studio modelId.");
  const mcp = await TripoMcpClient.connect(host);
  const { riggedModelId, reusedRig } = await ensureRiggedModel(host, mcp, input, sourceGlb);
  const bytes = await exportAndDownloadGlb(host, mcp, { model_ids: [riggedModelId] });
  const fileName = `tripo-studio-rigged-${Date.now()}.glb`;
  const savedPath = await host.save(fileName, bytes);
  return {
    text: `Rigged with Tripo Studio (${input.topology ?? "biped"} / ${input.spec ?? "tripo"}${reusedRig ? ", reused rig" : ""})${idNote(riggedModelId)}:`,
    data: { path: projectRelPath(host, savedPath, fileName), riggedModelId, modelId: riggedModelId, reusedRig },
  };
}

/** Rigs (reusing cached paid rigs for 6 days) and retargets preset animations onto a GLB character. */
export async function animateModel(host, input) {
  const topology = input.topology ?? "biped";
  const moves = (input.moves?.length ? input.moves : ["idle", "walk"]).slice(0, MAX_RETARGET_ANIMATIONS);
  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  if (!sourceGlb && !input.modelId) throw new Error("Provide a .glb character model in the project or a Tripo Studio modelId.");

  const mcp = await TripoMcpClient.connect(host);
  const { riggedModelId, reusedRig } = await ensureRiggedModel(host, mcp, input, sourceGlb);

  const motionIds = await resolveMotionIds(mcp, topology, moves);
  const retargetTool = await mcp.findTool(["tripo_retarget_model"], /retarget_model/i);
  if (!retargetTool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_retarget_model.");

  const animationTaskIds = [];
  for (let i = 0; i < motionIds.length; i++) {
    const motionId = motionIds[i];
    const retargetKey = sha256(canonical({ project: host.project ?? "", entry: "retarget", riggedModelId, motionId }));
    const taskId = await runTrackedTask(host, mcp, {
      key: retargetKey,
      label: `retargeting animation ${i + 1}/${motionIds.length}`,
      submit: async (idempotencyKey) => {
        const { data } = await mcp.callTool(retargetTool, {
          idempotency_key: idempotencyKey,
          source_model_id: riggedModelId,
          motion_source: "preset",
          motion_id: motionId,
        });
        return data;
      },
      after: async (done) => done.id ?? deepFindString(done.data, ["task_id", "taskId"]),
    });
    if (taskId) animationTaskIds.push(taskId);
  }

  const bytes = await exportAndDownloadGlb(host, mcp, { model_ids: [riggedModelId] }, { animations: animationTaskIds });
  const fileName = `tripo-studio-animated-${Date.now()}.glb`;
  const savedPath = await host.save(fileName, bytes);
  return {
    text: `Animated with Tripo Studio (${motionIds.length} ${motionIds.length === 1 ? "clip" : "clips"}${reusedRig ? ", reused rig" : ""})${idNote(riggedModelId)}:`,
    data: {
      path: projectRelPath(host, savedPath, fileName),
      riggedModelId,
      modelId: riggedModelId,
      reusedRig,
      motionIds,
      animationTaskIds,
    },
  };
}

/** Creates a custom animation from 1–5 text segments (`tripo_text_to_motion`) and optionally retargets onto a character. */
export async function textToMotion(host, input) {
  const segments = Array.isArray(input.segments) && input.segments.length
    ? input.segments.slice(0, 5).map((seg) => ({
        prompt: String(seg.prompt ?? "").trim(),
        duration_seconds: Math.min(10, Math.max(1, Number(seg.durationSeconds ?? seg.duration_seconds ?? 3))),
        ...(Array.isArray(seg.waypoints) && seg.waypoints.length === 2 ? { waypoints: seg.waypoints } : {}),
      }))
    : input.prompt?.trim()
      ? [{ prompt: input.prompt.trim(), duration_seconds: Math.min(10, Math.max(1, Number(input.durationSeconds ?? 4))) }]
      : [];
  if (!segments.length || segments.some((s) => !s.prompt)) {
    throw new Error("Provide a motion prompt or 1–5 motion segments.");
  }

  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  const mcp = await TripoMcpClient.connect(host);
  const motionKey = sha256(canonical({ project: host.project ?? "", entry: "text-to-motion", segments }));

  const motionId = await runTrackedTask(host, mcp, {
    key: motionKey,
    label: "generating custom motion",
    submit: async (idempotencyKey) => {
      const tool = await mcp.findTool(["tripo_text_to_motion"], /text_to_motion/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_text_to_motion.");
      const { data } = await mcp.callTool(tool, {
        idempotency_key: idempotencyKey,
        segments,
      });
      return data;
    },
    after: async (done) => {
      const id = deepFindString(done.data, ["motion_id", "motionId"]);
      if (!id) throw new Error("Tripo Studio text_to_motion did not return a motion_id.");
      return id;
    },
  });

  if (!sourceGlb && !input.modelId) {
    return {
      text: `Created custom motion ${motionId} with Tripo Studio.`,
      data: { motionId, segments },
    };
  }

  const { riggedModelId, reusedRig } = await ensureRiggedModel(host, mcp, input, sourceGlb);
  const retargetTool = await mcp.findTool(["tripo_retarget_model"], /retarget_model/i);
  if (!retargetTool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_retarget_model.");

  const retargetKey = sha256(canonical({ project: host.project ?? "", entry: "retarget-custom", riggedModelId, motionId }));
  const animationTaskId = await runTrackedTask(host, mcp, {
    key: retargetKey,
    label: "applying custom motion to character",
    submit: async (idempotencyKey) => {
      const { data } = await mcp.callTool(retargetTool, {
        idempotency_key: idempotencyKey,
        source_model_id: riggedModelId,
        motion_source: "user_generated",
        motion_id: motionId,
      });
      return data;
    },
    after: async (done) => done.id ?? deepFindString(done.data, ["task_id", "taskId"]),
  });

  const bytes = await exportAndDownloadGlb(host, mcp, { model_ids: [riggedModelId] }, { animations: animationTaskId ? [animationTaskId] : [] });
  const fileName = `tripo-studio-motion-${Date.now()}.glb`;
  const savedPath = await host.save(fileName, bytes);
  return {
    text: `Applied custom text-to-motion animation (${segments.length} segment${segments.length === 1 ? "" : "s"}${reusedRig ? ", reused rig" : ""})${idNote(riggedModelId)}:`,
    data: {
      path: projectRelPath(host, savedPath, fileName),
      motionId,
      riggedModelId,
      modelId: riggedModelId,
      reusedRig,
      animationTaskId,
    },
  };
}

/** Exports an owned model (or uploaded project GLB) in GLB, FBX, OBJ, USDZ, STL, or 3MF format. */
export async function exportModel(host, input) {
  const format = String(input.format ?? "glb").toLowerCase();
  if (!EXPORT_FORMATS.includes(format)) throw new Error(`Unsupported export format ${format}; allowed: ${EXPORT_FORMATS.join(", ")}`);
  const mcp = await TripoMcpClient.connect(host);
  const sourceModelId = await resolveSourceModelId(host, mcp, input);
  const { bytes, ext } = await exportAndDownload(host, mcp, { model_ids: [sourceModelId] }, {
    format,
    name: input.name,
    animations: input.animations,
    orientation: input.orientation,
    textureSize: input.textureSize,
    packUv: input.packUv,
    fbxPreset: input.fbxPreset,
    texturePackaging: input.texturePackaging,
    exportVertexColors: input.exportVertexColors,
  });
  const stem = String(input.name ?? `tripo-studio-export-${Date.now()}`).replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 80);
  const fileName = `${stem}.${ext}`;
  const savedPath = await host.save(fileName, bytes);
  return {
    text: `Exported ${format.toUpperCase()} (${bytes.length.toLocaleString("en-US")} bytes) with Tripo Studio:`,
    data: { path: projectRelPath(host, savedPath, fileName), format, ext, modelId: sourceModelId, bytes: bytes.length },
  };
}

/** Lists live official motion presets for a skeleton topology (`tripo_list_motion_presets`). */
export async function listMotionPresets(host, input = {}) {
  const topology = input.topology ?? "biped";
  const mcp = await TripoMcpClient.connect(host);
  const listTool = await mcp.findTool(["tripo_list_motion_presets"], /list_motion_presets/i);
  if (!listTool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_list_motion_presets.");
  const presets = [];
  let pageToken = input.pageToken;
  const maxPages = input.pageToken ? 1 : 3;
  for (let page = 0; page < maxPages; page++) {
    const { data } = await mcp.callTool(listTool, {
      topology,
      page_size: 50,
      ...(pageToken ? { page_token: pageToken } : {}),
    });
    const items = Array.isArray(data?.presets)
      ? data.presets
      : Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data?.motions)
          ? data.motions
          : [];
    presets.push(...items);
    pageToken = deepFindString(data, ["next_page_token", "nextCursor"]);
    if (!pageToken) break;
  }
  return {
    text: `Found ${presets.length} ${topology} motion presets on Tripo Studio.`,
    data: { topology, count: presets.length, presets, ...(pageToken ? { nextPageToken: pageToken } : {}) },
  };
}

/** Lists the user's personal Tripo Studio cloud 3D model library (`tripo_list_model_assets`). */
export async function listAssets(host, input = {}) {
  const mcp = await TripoMcpClient.connect(host);
  const tool = await mcp.findTool(["tripo_list_model_assets"], /list_model_assets/i);
  if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_list_model_assets.");
  const pageSize = Math.min(50, Math.max(1, Number(input.pageSize ?? 20)));
  const { data } = await mcp.callTool(tool, {
    page_size: pageSize,
    ...(input.pageToken ? { page_token: input.pageToken } : {}),
  });
  const models = Array.isArray(data?.models)
    ? data.models
    : Array.isArray(data?.assets)
      ? data.assets
      : Array.isArray(data?.items)
        ? data.items
        : [];
  const nextPageToken = deepFindString(data, ["next_page_token", "nextCursor"]);
  return {
    text: `Listed ${models.length} Tripo Studio cloud model${models.length === 1 ? "" : "s"}.`,
    data: { count: models.length, models, ...(nextPageToken ? { nextPageToken } : {}) },
  };
}

/** Reads detailed metadata (preview URL, part_names, animations) for one Tripo Studio model asset. */
export async function getAsset(host, input) {
  if (!input.modelId) throw new Error("Provide a Tripo Studio modelId.");
  const mcp = await TripoMcpClient.connect(host);
  const tool = await mcp.findTool(["tripo_get_model_asset"], /get_model_asset$/i);
  if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_get_model_asset.");
  const { data } = await mcp.callTool(tool, { model_id: input.modelId });
  const partNames = deepFindStrings(data, ["part_names", "partNames"]);
  return {
    text: `Loaded Tripo Studio asset ${input.modelId}${partNames.length ? ` (${partNames.length} parts)` : ""}.`,
    data: { modelId: input.modelId, asset: data, partNames },
  };
}

/** Lists active or recent Tripo Studio model tasks. */
export async function listTasks(host, input = {}) {
  const mcp = await TripoMcpClient.connect(host);
  const activeOnly = input.activeOnly ?? true;
  const tool = activeOnly
    ? await mcp.findTool(["tripo_list_active_model_tasks"], /list_active_model_tasks/i)
    : await mcp.findTool(["tripo_list_model_tasks"], /list_model_tasks$/i);
  if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose task listing.");
  const pageSize = Math.min(50, Math.max(1, Number(input.pageSize ?? 20)));
  const { data } = await mcp.callTool(tool, {
    page_size: pageSize,
    ...(input.pageToken ? { page_token: input.pageToken } : {}),
  });
  const tasks = Array.isArray(data?.tasks)
    ? data.tasks
    : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.model_tasks)
        ? data.model_tasks
        : [];
  const nextPageToken = deepFindString(data, ["next_page_token", "nextCursor"]);
  return {
    text: `Found ${tasks.length} ${activeOnly ? "active " : ""}Tripo Studio task${tasks.length === 1 ? "" : "s"}.`,
    data: { count: tasks.length, tasks, ...(nextPageToken ? { nextPageToken } : {}) },
  };
}

/** Cancels a running Tripo Studio model task. */
export async function cancelTask(host, input) {
  if (!input.taskId) throw new Error("Provide a taskId to cancel.");
  const mcp = await TripoMcpClient.connect(host);
  const tool = await mcp.findTool(["tripo_cancel_model_task"], /cancel_model_task/i);
  if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_cancel_model_task.");
  const { data } = await mcp.callTool(tool, { task_id: input.taskId });
  return {
    text: `Requested cancellation for Tripo Studio task ${input.taskId}.`,
    data,
  };
}

async function resolveMotionIds(mcp, topology, requested) {
  const needsLookup = requested.some((m) => !m.includes(":"));
  if (!needsLookup) return requested;
  const listTool = await mcp.findTool(["tripo_list_motion_presets"], /list_motion_presets/i);
  if (!listTool) return requested;
  const presets = [];
  let pageToken;
  for (let page = 0; page < 5; page++) {
    const { data } = await mcp.callTool(listTool, {
      topology,
      page_size: 50,
      ...(pageToken ? { page_token: pageToken } : {}),
    });
    const items = Array.isArray(data?.presets)
      ? data.presets
      : Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data?.motions)
          ? data.motions
          : [];
    presets.push(...items);
    pageToken = deepFindString(data, ["next_page_token", "nextCursor"]);
    if (!pageToken) break;
  }
  return requested.map((want) => {
    if (want.includes(":")) return want;
    const lower = want.toLowerCase();
    const match = presets.find(
      (p) =>
        isRecord(p) &&
        (String(p.motion_id ?? p.id ?? "").toLowerCase().endsWith(`:${lower}`) ||
          String(p.title ?? p.name ?? "").toLowerCase() === lower ||
          String(p.action_type ?? "").toLowerCase() === lower),
    );
    return match ? String(match.motion_id ?? match.id) : want;
  });
}

function countItems(data, keys) {
  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key].length;
  }
  if (Array.isArray(data)) return data.length;
  return undefined;
}

/** Queries live Tripo Studio MCP session overview (tool count, active tasks, recent models, and balance if exposed). */
export async function getBalance(host) {
  const mcp = await TripoMcpClient.connect(host);
  const tools = await mcp.listTools();
  const toolCount = tools.size;

  const activeTool = tools.get("tripo_list_active_model_tasks");
  const modelsTool = tools.get("tripo_list_model_assets");
  const balanceTool = await mcp.findTool(
    ["tripo_get_balance", "tripo_get_billing", "tripo_get_credits"],
    /balance|billing|credit|wallet/i,
  );

  const [activeRes, modelsRes, balRes] = await Promise.all([
    activeTool ? mcp.callTool(activeTool, { page_size: 50 }).catch(() => null) : null,
    modelsTool ? mcp.callTool(modelsTool, { page_size: 50 }).catch(() => null) : null,
    balanceTool ? mcp.callTool(balanceTool, {}).catch(() => null) : null,
  ]);

  const activeTasks = activeRes ? countItems(activeRes.data, ["tasks", "items", "model_tasks"]) : undefined;
  const recentModels = modelsRes ? countItems(modelsRes.data, ["models", "assets", "items"]) : undefined;
  const hasMoreModels = Boolean(modelsRes && deepFindString(modelsRes.data, ["next_page_token"]));
  const credits = balRes
    ? deepFindNumber(balRes.data, ["total_credits", "available_credits", "remaining_credits", "credits", "balance", "available", "total"])
    : undefined;
  const plan = balRes ? deepFindString(balRes.data, ["plan", "tier", "plan_name", "subscription_tier"]) : undefined;

  const parts = [`Connected to Tripo Studio MCP (${toolCount} tools)`];
  if (credits !== undefined) parts.push(`balance: ${credits.toLocaleString("en-US")} credits${plan ? ` (${plan})` : ""}`);
  if (activeTasks !== undefined) parts.push(`${activeTasks} active task${activeTasks === 1 ? "" : "s"}`);
  if (recentModels !== undefined) parts.push(`${recentModels}${hasMoreModels ? "+" : ""} Studio model${recentModels === 1 ? "" : "s"}`);
  if (credits === undefined) parts.push("credit balance is viewed at studio.tripo3d.ai (not exposed over MCP)");

  return {
    text: parts.join(" · "),
    data: {
      connected: true,
      toolCount,
      ...(activeTasks !== undefined ? { activeTasks } : {}),
      ...(recentModels !== undefined ? { recentModels, hasMoreModels } : {}),
      ...(credits !== undefined ? { credits } : {}),
      ...(plan ? { plan } : {}),
    },
  };
}
