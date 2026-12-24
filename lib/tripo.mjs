// High-level Tripo Studio 3D workflows over Tripo Studio MCP:
// upload grants, text/image/multiview generation, retexturing, smart low-poly, rigging & animation,
// idempotent task receipts, paid-rig reuse, and verified GLB delivery.
import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import { adaptArguments, matchSchemaEnum, TripoMcpClient } from "./mcp.mjs";
import { readJsonFile, writeJsonFile } from "./oauth.mjs";

const POLL_INITIAL_MS = 2_000;
const POLL_STEADY_MS = 3_000;
const RECEIPT_TTL_MS = 24 * 60 * 60 * 1000;
const RIG_MAX_AGE_MS = 6 * 24 * 60 * 60 * 1000;
const RECEIPTS_DIR = "pending-tasks";
const RIGS_DIR = "rigs";
const VIEWS = ["front", "left", "back", "right"];
const MAX_RETARGET_ANIMATIONS = 5;

export const MODELS = {
  "v3.5-20261108": { title: "Tripo HD v3.5", family: "hd", faces: [100, 1_500_000, 30_000], matchers: [/^v3\.5/i, /3\.5/] },
  P2: { title: "Tripo Smart Mesh P2", family: "smart_mesh", faces: [48, 50_000, 10_000], matchers: [/^P2\b/i, /^P2-/i, /nexus.*2/i] },
  P1: { title: "Tripo Smart Mesh P1", family: "smart_mesh", faces: [48, 20_000, 4_000], matchers: [/^P1\b/i, /^P1-/i, /nexus.*1/i] },
  "v3.1-20260211": { title: "Tripo HD v3.1", family: "hd", faces: [100, 1_500_000, 30_000], matchers: [/^v3\.1/i] },
  "v3.0-20250812": { title: "Tripo HD v3.0", family: "hd", faces: [100, 1_000_000, 30_000], matchers: [/^v3\.0/i] },
  "v2.5-20250123": { title: "Tripo HD v2.5", family: "hd", faces: [100, 500_000, 30_000], matchers: [/^v2\.5/i] },
};

export const RIG_TOPOLOGIES = ["biped", "quadruped", "hexapod", "octopod", "serpentine", "aquatic"];
export const RIG_SPECS = ["tripo", "mixamo", "blender", "unity", "unreal", "vrm"];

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

/** Detects image MIME type from magic bytes (PNG, JPEG, WebP). */
export async function readProjectPicture(host, file) {
  const bytes = Buffer.from(await host.read(file));
  if (!bytes.length) throw new Error(`${file} is empty.`);
  let contentType;
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    contentType = "image/png";
  } else if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    contentType = "image/jpeg";
  } else if (bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") {
    contentType = "image/webp";
  } else {
    throw new Error(`${file} must be a PNG, JPEG, or WebP image.`);
  }
  return { bytes, contentType, sha256: sha256(bytes) };
}

/** Reads a local .glb file from the project and verifies GLB header bytes. */
export async function readProjectGlb(host, file) {
  const bytes = Buffer.from(await host.read(file));
  if (bytes.length < 12 || bytes.subarray(0, 4).toString("ascii") !== "glTF") {
    throw new Error(`${file} is not a valid binary .glb model.`);
  }
  return { bytes, sha256: sha256(bytes) };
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
  const tool = await mcp.findTool(["tripo_create_image_upload_grant"], /create_image_upload_grant|image_upload/i);
  if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_create_image_upload_grant.");
  const args = adaptArguments(tool, [
    [["content_type", "mime_type", "media_type"], picture.contentType],
    [["size_bytes", "file_size", "size"], picture.bytes.length],
  ]);
  const { data } = await mcp.callTool(tool, args);
  return executeUploadGrant(host, data, picture.bytes, picture.contentType);
}

async function uploadModel(host, mcp, modelFile) {
  const tool = await mcp.findTool(["tripo_create_model_upload_grant"], /create_model_upload_grant|model_upload/i);
  if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_create_model_upload_grant.");
  const args = adaptArguments(tool, [
    [["format", "file_format", "ext"], "glb"],
    [["size_bytes", "file_size", "size"], modelFile.bytes.length],
  ]);
  const { data } = await mcp.callTool(tool, args);
  const objectKey = await executeUploadGrant(host, data, modelFile.bytes, "application/octet-stream");

  // If the server requires importing the uploaded model into a source_model_id, do so automatically.
  const importTool = await mcp.findTool(["tripo_import_model"], /import_model/i);
  if (!importTool) return { objectKey };
  const importArgs = adaptArguments(importTool, [
    [["object_key", "model_key", "file_key"], objectKey],
    [["format", "file_format"], "glb"],
  ]);
  const imported = await mcp.callTool(importTool, importArgs);
  const taskId = deepFindString(imported.data, ["task_id", "taskId"]);
  if (taskId) {
    const done = await pollModelTask(host, mcp, taskId, "importing model");
    const modelId = extractModelId(done);
    return { objectKey, ...(modelId ? { modelId } : {}) };
  }
  const modelId = extractModelId(imported.data);
  return { objectKey, ...(modelId ? { modelId } : {}) };
}

function extractTaskObject(data) {
  return isRecord(data?.task) ? data.task : isRecord(data) ? data : {};
}

function extractModelId(data) {
  const ids = deepFindStrings(data, ["model_ids", "modelIds"]);
  if (ids.length) return ids[0];
  return deepFindString(data, ["model_id", "modelId", "source_model_id"]);
}

function normalizeStatus(raw) {
  const s = String(raw ?? "").toLowerCase();
  if (["success", "succeeded", "completed", "done"].includes(s)) return "success";
  if (["fail", "failed", "error", "errored", "expire", "expired", "cancel", "cancelled", "canceled"].includes(s)) return "failed";
  return "running";
}

/** Polls a Tripo Studio task until terminal state, reporting live progress fractions. */
export async function pollModelTask(host, mcp, taskId, label) {
  const pollTool = await mcp.findTool(["tripo_get_model_task", "tripo_get_task"], /get_model_task|get_task/i);
  if (!pollTool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_get_model_task.");
  for (let attempt = 0; ; attempt++) {
    const args = adaptArguments(pollTool, [[["task_id", "taskId", "id"], taskId]]);
    const { data } = await mcp.callTool(pollTool, args);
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

/** Runs a paid task with a persistent idempotency receipt so retries resume instead of double-charging credits. */
async function runTrackedTask(host, mcp, { key, label, submit, after }) {
  const receiptFile = storePath(host, RECEIPTS_DIR, key);
  const existing = await readJsonFile(receiptFile);
  let taskId;
  if (existing?.taskId && Date.now() - Date.parse(existing.createdAt ?? "") < RECEIPT_TTL_MS) {
    taskId = existing.taskId;
    host.progress(`Resuming Tripo Studio task ${taskId}`);
  }
  if (!taskId) {
    const submitted = await submit();
    taskId = deepFindString(submitted, ["task_id", "taskId", "id"]);
    if (!taskId) {
      // Some MCP tools wait synchronously and return model_ids/download_url directly.
      return after({ id: undefined, data: submitted });
    }
    await writeJsonFile(receiptFile, { taskId, createdAt: new Date().toISOString() }, 0o600).catch(() => {});
  }
  try {
    const done = await pollModelTask(host, mcp, taskId, label);
    const result = await after({ id: taskId, data: done });
    await rm(receiptFile, { force: true }).catch(() => {});
    return result;
  } catch (cause) {
    if (cause?.terminal) await rm(receiptFile, { force: true }).catch(() => {});
    throw cause;
  }
}

/** Exports a Tripo Studio model_id to GLB (with optional animations) and downloads the verified GLB bytes. */
async function exportAndDownloadGlb(host, mcp, doneData, { animations } = {}) {
  // Fast path: direct GLB download link already present and no custom animations requested.
  if (!animations?.length) {
    const directUrl = deepFindString(doneData, ["glb_url", "model_url", "pbr_model_url"]);
    if (directUrl && /^https?:\/\//i.test(directUrl)) {
      return downloadVerifiedGlb(host, directUrl);
    }
  }

  const modelId = extractModelId(doneData);
  if (!modelId) {
    const fallbackUrl = deepFindString(doneData, ["download_url", "downloadUrl"]);
    if (fallbackUrl && /^https?:\/\//i.test(fallbackUrl)) return downloadVerifiedGlb(host, fallbackUrl);
    throw new Error("Tripo Studio finished the task without returning a model ID or download URL.");
  }

  // Export explicitly to GLB (matches workflows.md step 4–5).
  const exportTool = await mcp.findTool(["tripo_export_model"], /export_model/i);
  let downloadUrl;
  if (exportTool) {
    host.progress("Exporting GLB from Tripo Studio");
    const exportArgs = adaptArguments(exportTool, [
      [["source_model_id", "model_id", "modelId"], modelId],
      [["format", "out_format", "file_format"], "glb"],
      ...(animations?.length ? [[["animations", "animation_task_ids"], animations]] : []),
    ]);
    const exported = await mcp.callTool(exportTool, exportArgs);
    let exportData = exported.data;
    const exportTaskId = deepFindString(exportData, ["task_id", "taskId"]);
    if (exportTaskId && normalizeStatus(extractTaskObject(exportData).status) !== "success") {
      exportData = await pollModelTask(host, mcp, exportTaskId, "exporting GLB");
    }
    const exportId = deepFindString(exportData, ["export_id", "exportId"]);
    downloadUrl = deepFindString(exportData, ["download_url", "downloadUrl", "glb_url", "url"]);
    if (!downloadUrl && exportId) {
      const getExportTool = await mcp.findTool(["tripo_get_model_export"], /get_model_export/i);
      if (getExportTool) {
        const fetched = await mcp.callTool(getExportTool, adaptArguments(getExportTool, [[["export_id", "exportId", "id"], exportId]]));
        downloadUrl = deepFindString(fetched.data, ["download_url", "downloadUrl", "glb_url", "url"]);
      }
    }
  }

  if (!downloadUrl) {
    const assetTool = await mcp.findTool(["tripo_get_model_asset"], /get_model_asset/i);
    if (assetTool) {
      const asset = await mcp.callTool(assetTool, adaptArguments(assetTool, [[["model_id", "modelId", "id"], modelId]]));
      downloadUrl = deepFindString(asset.data, ["download_url", "downloadUrl", "glb_url", "model_url"]);
    }
  }
  if (!downloadUrl || !/^https?:\/\//i.test(downloadUrl)) {
    throw new Error(`Tripo Studio model ${modelId} has no GLB download link yet.`);
  }
  return downloadVerifiedGlb(host, downloadUrl);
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

/** Generates a 3D model from text, 1 picture, or up to 4 multi-view pictures onto Canvas. */
export async function generateModel(host, input) {
  const id = input.model ?? "v3.5-20261108";
  const spec = MODELS[id];
  if (!spec) throw new Error(`Tripo Studio has no model ${id}; available: ${Object.keys(MODELS).join(", ")}`);
  const [minFaces, maxFaces, defaultFaces] = spec.faces;
  const faces = input.faces ?? defaultFaces;
  if (faces < minFaces || faces > maxFaces) {
    throw new Error(`${spec.title} supports ${minFaces.toLocaleString("en-US")} to ${maxFaces.toLocaleString("en-US")} faces.`);
  }
  const texture = input.texture ?? true;
  const pbr = texture && (input.pbr ?? false);
  const quad = input.quad ?? false;
  const textureResolution = texture ? (input.textureResolution ?? "2K") : undefined;
  const images = input.images ?? [];
  const prompt = input.prompt?.trim();
  if (!images.length && !prompt) throw new Error("Provide a prompt or at least one reference image.");

  const pictures = [];
  for (const file of images) pictures.push(await readProjectPicture(host, file));

  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(
    canonical({
      project: host.project ?? "",
      entry: "model",
      model: id,
      faces,
      texture,
      pbr,
      quad,
      textureResolution,
      ...(pictures.length ? { images: pictures.map((p) => ({ type: p.contentType, sha256: p.sha256 })) } : { prompt }),
    }),
  );

  return runTrackedTask(host, mcp, {
    key,
    label: `generating ${spec.title}`,
    submit: async () => {
      const keys = [];
      for (let i = 0; i < pictures.length; i++) {
        host.progress(pictures.length > 1 ? `Uploading view ${i + 1}/${pictures.length} to Tripo Studio` : "Uploading image to Tripo Studio");
        keys.push(await uploadPicture(host, mcp, pictures[i]));
      }
      const mode = !keys.length ? "text" : keys.length === 1 ? "image" : "multiview";
      const tool =
        mode === "text"
          ? await mcp.findTool(["tripo_text_to_model", "tripo_generate_model"], /text_to_model|generate_model/i)
          : mode === "image"
            ? await mcp.findTool(["tripo_image_to_model", "tripo_generate_model"], /image_to_model/i)
            : await mcp.findTool(["tripo_multiview_to_model"], /multiview_to_model/i);
      if (!tool) throw new Error(`Connected Tripo Studio MCP server does not expose a ${mode}-to-3D tool.`);

      const resolvedVersion = matchSchemaEnum(tool, ["model_version", "model", "version"], id, spec.matchers);
      const resolvedFamily = matchSchemaEnum(tool, ["family", "model_family"], spec.family, [new RegExp(spec.family, "i")]);

      const commonArgs = [
        [["model_version", "model", "version"], resolvedVersion],
        [["family", "model_family"], resolvedFamily],
        [["face_limit", "target_polycount", "faces"], faces],
        [["texture", "enable_texture"], texture],
        [["pbr", "enable_pbr"], pbr],
        [["quad", "quad_mesh"], quad || undefined],
        ...(textureResolution ? [[["texture_resolution", "texture_quality"], textureResolution]] : []),
      ];

      let modeArgs;
      if (mode === "text") {
        modeArgs = [[["prompt", "text"], prompt]];
      } else if (mode === "image") {
        modeArgs = [
          [["image_key", "object_key", "image", "input"], keys[0]],
          ...(prompt ? [[["prompt", "text"], prompt]] : []),
        ];
      } else {
        const viewMap = Object.fromEntries(keys.map((k, i) => [VIEWS[i], k]));
        modeArgs = [
          [["front"], viewMap.front],
          [["left"], viewMap.left],
          [["back"], viewMap.back],
          [["right"], viewMap.right],
          [["images", "views"], viewMap],
          ...(prompt ? [[["prompt", "text"], prompt]] : []),
        ];
      }

      host.progress(`Submitting to Tripo Studio (${spec.title})`);
      const { data } = await mcp.callTool(tool, adaptArguments(tool, [...commonArgs, ...modeArgs]));
      return data;
    },
    after: async (done) => {
      const bytes = await exportAndDownloadGlb(host, mcp, done.data);
      await host.save(`tripo-studio-${id.toLowerCase()}-${Date.now()}.glb`, bytes);
      const modelId = extractModelId(done.data);
      return {
        text: `Generated with ${spec.title} (Tripo Studio credits):`,
        data: { model: id, ...(done.id ? { task: done.id } : {}), ...(modelId ? { modelId } : {}) },
      };
    },
  });
}

/** Retextures an existing project GLB (or Tripo Studio modelId) using Studio credits. */
export async function retextureModel(host, input) {
  const prompt = input.prompt?.trim();
  const image = input.image?.trim();
  if (prompt && image) throw new Error("Pass either a text prompt or a reference picture, not both.");
  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  if (!sourceGlb && !input.modelId) throw new Error("Provide a .glb file in the project or a Tripo Studio modelId.");
  const picture = image ? await readProjectPicture(host, image) : undefined;
  const pbr = input.pbr ?? false;
  const textureResolution = input.textureResolution ?? "2K";

  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(
    canonical({
      project: host.project ?? "",
      entry: "retexture",
      source: input.modelId ? { modelId: input.modelId } : { sha256: sourceGlb.sha256 },
      pbr,
      textureResolution,
      ...(picture ? { image: picture.sha256 } : prompt ? { prompt } : {}),
    }),
  );

  return runTrackedTask(host, mcp, {
    key,
    label: "retexturing model",
    submit: async () => {
      const tool = await mcp.findTool(["tripo_texture_model"], /texture_model/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_texture_model.");
      let sourceModelId = input.modelId;
      let objectKey;
      if (!sourceModelId) {
        host.progress("Uploading GLB to Tripo Studio");
        const uploaded = await uploadModel(host, mcp, sourceGlb);
        sourceModelId = uploaded.modelId;
        objectKey = uploaded.objectKey;
      }
      const imageKey = picture ? (host.progress("Uploading reference image"), await uploadPicture(host, mcp, picture)) : undefined;
      host.progress("Submitting retexture task");
      const { data } = await mcp.callTool(
        tool,
        adaptArguments(tool, [
          [["source_model_id", "model_id"], sourceModelId],
          ...(objectKey && !sourceModelId ? [[["object_key", "model_key"], objectKey]] : []),
          [["prompt", "text_prompt", "text"], prompt],
          [["image_key", "style_image_key", "reference_image"], imageKey],
          [["pbr", "enable_pbr"], pbr],
          [["texture_resolution", "resolution"], textureResolution],
        ]),
      );
      return data;
    },
    after: async (done) => {
      const bytes = await exportAndDownloadGlb(host, mcp, done.data);
      await host.save(`tripo-studio-retexture-${Date.now()}.glb`, bytes);
      const modelId = extractModelId(done.data);
      return {
        text: "Retextured with Tripo Studio:",
        data: { ...(done.id ? { task: done.id } : {}), ...(modelId ? { modelId } : {}) },
      };
    },
  });
}

/** Optimizes a project GLB into a game-ready low-poly mesh via Smart Low-Poly. */
export async function lowpolyModel(host, input) {
  const faces = input.faces ?? 4_000;
  const quad = input.quad ?? false;
  const smartUv = input.smartUv ?? false;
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
      smartUv,
    }),
  );

  return runTrackedTask(host, mcp, {
    key,
    label: "optimizing low-poly mesh",
    submit: async () => {
      const tool = await mcp.findTool(["tripo_smart_low_poly_model", "tripo_remesh_model"], /low_poly|remesh/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_smart_low_poly_model.");
      let sourceModelId = input.modelId;
      let objectKey;
      if (!sourceModelId) {
        host.progress("Uploading GLB to Tripo Studio");
        const uploaded = await uploadModel(host, mcp, sourceGlb);
        sourceModelId = uploaded.modelId;
        objectKey = uploaded.objectKey;
      }
      host.progress("Submitting Smart Low-Poly task");
      const { data } = await mcp.callTool(
        tool,
        adaptArguments(tool, [
          [["source_model_id", "model_id"], sourceModelId],
          ...(objectKey && !sourceModelId ? [[["object_key", "model_key"], objectKey]] : []),
          [["face_limit", "faces", "target_polycount"], faces],
          [["quad", "quad_mesh"], quad],
          [["topology"], quad ? "quad" : "triangle"],
          [["smart_uv"], smartUv],
        ]),
      );
      return data;
    },
    after: async (done) => {
      const bytes = await exportAndDownloadGlb(host, mcp, done.data);
      await host.save(`tripo-studio-lowpoly-${Date.now()}.glb`, bytes);
      const modelId = extractModelId(done.data);
      return {
        text: `Optimized to ~${faces.toLocaleString("en-US")} ${quad ? "quad" : "triangle"} faces with Tripo Studio:`,
        data: { faces, quad, ...(done.id ? { task: done.id } : {}), ...(modelId ? { modelId } : {}) },
      };
    },
  });
}

/** Rigs (reusing cached paid rigs for 6 days) and retargets preset animations onto a GLB character. */
export async function animateModel(host, input) {
  const topology = input.topology ?? "biped";
  const spec = input.spec ?? "tripo";
  const moves = (input.moves?.length ? input.moves : ["idle", "walk"]).slice(0, MAX_RETARGET_ANIMATIONS);
  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  if (!sourceGlb && !input.modelId) throw new Error("Provide a .glb character model in the project or a Tripo Studio modelId.");

  const mcp = await TripoMcpClient.connect(host);
  const rigHash = sha256(canonical({ source: input.modelId ?? sourceGlb.sha256, topology, spec }));
  const rigFile = storePath(host, RIGS_DIR, rigHash);
  const cachedRig = await readJsonFile(rigFile);

  let riggedModelId;
  let reusedRig = false;
  if (cachedRig?.modelId && Date.now() - Date.parse(cachedRig.createdAt ?? "") < RIG_MAX_AGE_MS) {
    riggedModelId = cachedRig.modelId;
    reusedRig = true;
  }

  if (!riggedModelId) {
    const rigKey = sha256(canonical({ project: host.project ?? "", entry: "rig", rigHash }));
    const rigResult = await runTrackedTask(host, mcp, {
      key: rigKey,
      label: "rigging character",
      submit: async () => {
        const rigTool = await mcp.findTool(["tripo_rig_model"], /rig_model/i);
        if (!rigTool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_rig_model.");
        let sourceModelId = input.modelId;
        let objectKey;
        if (!sourceModelId) {
          host.progress("Uploading character GLB to Tripo Studio");
          const uploaded = await uploadModel(host, mcp, sourceGlb);
          sourceModelId = uploaded.modelId;
          objectKey = uploaded.objectKey;
        }
        host.progress("Submitting rig task");
        const { data } = await mcp.callTool(
          rigTool,
          adaptArguments(rigTool, [
            [["source_model_id", "model_id"], sourceModelId],
            ...(objectKey && !sourceModelId ? [[["object_key", "model_key"], objectKey]] : []),
            [["topology", "rig_type"], topology],
            [["spec", "rig_spec"], spec],
          ]),
        );
        return data;
      },
      after: async (done) => {
        const modelId = extractModelId(done.data);
        if (!modelId) throw new Error("Tripo Studio rig task did not return a rigged model ID.");
        await writeJsonFile(rigFile, { modelId, createdAt: new Date().toISOString() }, 0o600).catch(() => {});
        return modelId;
      },
    });
    riggedModelId = rigResult;
  }

  // Resolve human-friendly move names via tripo_list_motion_presets when needed.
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
      submit: async () => {
        const { data } = await mcp.callTool(
          retargetTool,
          adaptArguments(retargetTool, [
            [["source_model_id", "model_id"], riggedModelId],
            [["motion_source"], "preset"],
            [["motion_id", "animation"], motionId],
          ]),
        );
        return data;
      },
      after: async (done) => done.id ?? deepFindString(done.data, ["task_id", "taskId"]),
    });
    if (taskId) animationTaskIds.push(taskId);
  }

  const bytes = await exportAndDownloadGlb(host, mcp, { model_ids: [riggedModelId] }, { animations: animationTaskIds });
  await host.save(`tripo-studio-animated-${Date.now()}.glb`, bytes);
  return {
    text: `Animated with Tripo Studio (${motionIds.length} ${motionIds.length === 1 ? "clip" : "clips"}${reusedRig ? ", reused rig" : ""}):`,
    data: { riggedModelId, reusedRig, motionIds, animationTaskIds },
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
    const { data } = await mcp.callTool(
      listTool,
      adaptArguments(listTool, [
        [["topology", "rig_type"], topology],
        ...(pageToken ? [[["page_token", "cursor"], pageToken]] : []),
      ]),
    );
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

/** Queries Tripo Studio credit balance & plan information via MCP. */
export async function getBalance(host) {
  const mcp = await TripoMcpClient.connect(host);
  const tool = await mcp.findTool(
    ["tripo_get_balance", "tripo_get_billing", "tripo_get_account", "tripo_get_credits", "tripo_get_user_info"],
    /balance|billing|credit|account|subscription|quota|wallet/i,
  );
  if (!tool) {
    const tools = [...(await mcp.listTools()).keys()];
    return {
      text: `Connected to Tripo Studio MCP (${tools.length} tools available). No dedicated balance tool was advertised by the server.`,
      data: { connected: true, toolCount: tools.length, tools },
    };
  }
  const { data, text } = await mcp.callTool(tool, {});
  const credits = deepFindNumber(data, [
    "total_credits",
    "available_credits",
    "remaining_credits",
    "credits",
    "balance",
    "available",
    "total",
  ]);
  const plan = deepFindString(data, ["plan", "tier", "plan_name", "subscription_tier", "plan_type", "membership"]);
  const summary =
    credits !== undefined
      ? `Tripo Studio balance: ${credits.toLocaleString("en-US")} credits${plan ? ` (${plan})` : ""}`
      : text || `Tripo Studio account: ${JSON.stringify(data)}`;
  return {
    text: summary,
    data: { connected: true, ...(credits !== undefined ? { credits } : {}), ...(plan ? { plan } : {}), raw: data },
  };
}
