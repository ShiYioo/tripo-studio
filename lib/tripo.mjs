// High-level Tripo Studio 3D workflows aligned verbatim with live Tripo Studio MCP (`https://msapi.tripo3d.ai/mcp`):
// upload grants, text/image/multiview generation, retexturing (+ optional PBR pass), smart low-poly,
// rigging & animation, server-side idempotency_key + local task receipts, paid-rig reuse, and verified GLB delivery.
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

export const MODELS = {
  "v3.5-20261108": { title: "Tripo HD v3.5", family: "hd", quadAllowed: false, faces: [500, 2_000_000, 30_000] },
  "Nexus-v2.0-20260801": { title: "Tripo Smart Mesh P2", family: "smart_mesh", quadAllowed: true, defaultQuad: true, faces: [500, 50_000, 5_000] },
  "Nexus-v1.0-20260214": { title: "Tripo Smart Mesh P1", family: "smart_mesh", quadAllowed: false, faces: [500, 20_000, 5_000] },
  "v3.1-20260211": { title: "Tripo HD v3.1", family: "hd", quadAllowed: true, faces: [500, 1_000_000, 30_000] },
  "v3.0-20250812": { title: "Tripo HD v3.0", family: "hd", quadAllowed: true, faces: [20_000, 1_000_000, 30_000] },
  "v2.5-20250123": { title: "Tripo HD v2.5", family: "hd", quadAllowed: true, faces: [20_000, 1_000_000, 30_000] },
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

export const RIG_TOPOLOGIES = ["biped", "quadruped", "hexapod", "octopod", "avian", "serpentine", "aquatic", "others"];
export const RIG_SPECS = ["tripo", "mixamo", "actorcore", "unity", "unreal", "vrm"];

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

function normalizeStatus(raw) {
  const s = String(raw ?? "").toLowerCase();
  if (["success", "succeeded", "completed", "done"].includes(s)) return "success";
  if (["fail", "failed", "error", "errored", "expire", "expired", "cancel", "cancelled", "canceled"].includes(s)) return "failed";
  return "running";
}

/** Polls a Tripo Studio task until terminal state, reporting live progress fractions and cancelling on abort. */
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
      // Best-effort server-side cancellation when user cancels the OhMyGame job.
      const cancelTool = await mcp.findTool(["tripo_cancel_model_task"], /cancel_model_task/i).catch(() => undefined);
      if (cancelTool) await mcp.callTool(cancelTool, { task_id: taskId }).catch(() => {});
      throw abortErr;
    }
  }
}

/** Runs a paid task with server-side `idempotency_key` + persistent local receipt so retries never double-charge. */
async function runTrackedTask(host, mcp, { key, label, submit, after }) {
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
    const done = await pollModelTask(host, mcp, taskId, label);
    const result = await after({ id: taskId, data: done });
    await rm(receiptFile, { force: true }).catch(() => {});
    return result;
  } catch (cause) {
    if (cause?.terminal) await rm(receiptFile, { force: true }).catch(() => {});
    throw cause;
  }
}

/** Exports an owned Tripo Studio `source_model_id` to GLB (with optional animations) and downloads verified GLB bytes. */
async function exportAndDownloadGlb(host, mcp, doneData, { animations } = {}) {
  const modelId = extractModelId(doneData);
  if (!modelId) {
    const fallbackUrl = deepFindString(doneData, ["download_url", "downloadUrl", "glb_url"]);
    if (fallbackUrl && /^https?:\/\//i.test(fallbackUrl)) return downloadVerifiedGlb(host, fallbackUrl);
    throw new Error("Tripo Studio finished the task without returning a model ID.");
  }

  const exportTool = await mcp.findTool(["tripo_export_model"], /export_model/i);
  if (!exportTool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_export_model.");

  host.progress("Exporting GLB from Tripo Studio");
  const exportKey = sha256(canonical({ entry: "export", modelId, format: "glb", animations: animations ?? [] }));
  const exported = await mcp.callTool(exportTool, {
    idempotency_key: exportKey,
    source_model_id: modelId,
    format: "glb",
    ...(animations?.length ? { animations } : {}),
  });

  let exportData = exported.data;
  const exportTaskId = deepFindString(exportData, ["task_id", "taskId"]);
  if (exportTaskId && normalizeStatus(extractTaskObject(exportData).status) !== "success") {
    exportData = await pollModelTask(host, mcp, exportTaskId, "exporting GLB");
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
    throw new Error(`Tripo Studio export for model ${modelId} did not return a GLB download URL.`);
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

function resolveTextureQuality(raw) {
  return TEXTURE_QUALITY_MAP[raw ?? "2K"] ?? "standard";
}

/** Generates a 3D model from text, 1 picture, or up to 4 multi-view pictures onto Canvas. */
export async function generateModel(host, input) {
  const rawId = input.model ?? "v3.5-20261108";
  const id = MODEL_ALIASES[rawId] ?? rawId;
  const spec = MODELS[id];
  if (!spec) throw new Error(`Tripo Studio has no model ${rawId}; available: ${Object.keys(MODELS).join(", ")}`);

  const [minFaces, maxFaces, defaultFaces] = spec.faces;
  const faces = input.faces ?? defaultFaces;
  if (faces < minFaces || faces > maxFaces) {
    throw new Error(`${spec.title} supports ${minFaces.toLocaleString("en-US")} to ${maxFaces.toLocaleString("en-US")} faces.`);
  }

  const texture = input.texture ?? true;
  const pbr = texture ? Boolean(input.pbr ?? false) : undefined;
  const textureQuality = texture ? resolveTextureQuality(input.textureResolution) : undefined;
  const quad = spec.quadAllowed ? (input.quad ?? spec.defaultQuad ?? false) : undefined;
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
      textureQuality,
      ...(pictures.length ? { images: pictures.map((p) => ({ type: p.contentType, sha256: p.sha256 })) } : { prompt }),
    }),
  );

  return runTrackedTask(host, mcp, {
    key,
    label: `generating ${spec.title}`,
    submit: async (idempotencyKey) => {
      const keys = [];
      for (let i = 0; i < pictures.length; i++) {
        host.progress(pictures.length > 1 ? `Uploading view ${i + 1}/${pictures.length} to Tripo Studio` : "Uploading image to Tripo Studio");
        keys.push(await uploadPicture(host, mcp, pictures[i]));
      }
      const mode = !keys.length ? "text" : keys.length === 1 ? "image" : "multiview";
      const tool =
        mode === "text"
          ? await mcp.findTool(["tripo_text_to_model"], /text_to_model/i)
          : mode === "image"
            ? await mcp.findTool(["tripo_image_to_model"], /image_to_model/i)
            : await mcp.findTool(["tripo_multiview_to_model"], /multiview_to_model/i);
      if (!tool) throw new Error(`Connected Tripo Studio MCP server does not expose a ${mode}-to-3D tool.`);

      // Respect Tripo Studio's strict schema rules: omit pbr & texture_quality when texture=false; omit quad on triangle-only versions.
      const commonArgs = [
        [["idempotency_key"], idempotencyKey],
        [["family"], spec.family],
        [["model_version"], id],
        [["face_limit"], faces],
        [["texture"], texture],
        ...(texture ? [[["pbr"], pbr], [["texture_quality"], textureQuality]] : []),
        ...(quad !== undefined ? [[["quad"], quad]] : []),
      ];

      let modeArgs;
      if (mode === "text") {
        modeArgs = [[["prompt_text"], prompt]];
      } else if (mode === "image") {
        modeArgs = [[["image_key"], keys[0]]];
      } else {
        modeArgs = keys.map((k, i) => [[VIEWS[i]], k]);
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

/** Retextures an existing project GLB (or Tripo Studio modelId), optionally chaining `tripo_generate_pbr`. */
export async function retextureModel(host, input) {
  const prompt = input.prompt?.trim();
  const image = input.image?.trim();
  if (prompt && image) throw new Error("Pass either a text prompt or a reference picture, not both.");
  if (!prompt && !image) throw new Error("Provide either a text prompt or a reference picture for Tripo Studio retexturing.");
  const sourceGlb = input.file ? await readProjectGlb(host, input.file) : undefined;
  if (!sourceGlb && !input.modelId) throw new Error("Provide a .glb file in the project or a Tripo Studio modelId.");
  const picture = image ? await readProjectPicture(host, image) : undefined;
  const pbr = Boolean(input.pbr ?? false);
  const textureQuality = resolveTextureQuality(input.textureResolution);

  const mcp = await TripoMcpClient.connect(host);
  const key = sha256(
    canonical({
      project: host.project ?? "",
      entry: "retexture",
      source: input.modelId ? { modelId: input.modelId } : { sha256: sourceGlb.sha256 },
      textureQuality,
      ...(picture ? { image: picture.sha256 } : { prompt }),
    }),
  );

  const textured = await runTrackedTask(host, mcp, {
    key,
    label: "retexturing model",
    submit: async (idempotencyKey) => {
      const tool = await mcp.findTool(["tripo_texture_model"], /texture_model/i);
      if (!tool) throw new Error("Connected Tripo Studio MCP server does not expose tripo_texture_model.");
      const sourceModelId = input.modelId ?? (host.progress("Uploading GLB to Tripo Studio"), await uploadAndImportModel(host, mcp, sourceGlb));
      const imageKey = picture ? (host.progress("Uploading reference image"), await uploadPicture(host, mcp, picture)) : undefined;
      host.progress("Submitting retexture task");
      const { data } = await mcp.callTool(tool, {
        idempotency_key: idempotencyKey,
        source_model_id: sourceModelId,
        texture_quality: textureQuality,
        delight: false,
        ...(imageKey ? { image_key: imageKey } : { prompt_text: prompt }),
      });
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
  await host.save(`tripo-studio-retexture-${Date.now()}.glb`, bytes);
  const modelId = extractModelId(finalData);
  return {
    text: `Retextured with Tripo Studio${pbr ? " (with PBR)" : ""}:`,
    data: { ...(textured.id ? { task: textured.id } : {}), ...(modelId ? { modelId } : {}) },
  };
}

/** Optimizes a project GLB into a game-ready low-poly mesh via `tripo_smart_low_poly_model`. */
export async function lowpolyModel(host, input) {
  const faces = input.faces ?? 4_000;
  const quad = Boolean(input.quad ?? false);
  const smartUv = Boolean(input.smartUv ?? false);
  const bake = input.bake ?? true;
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
      });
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
    riggedModelId = await runTrackedTask(host, mcp, {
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
  }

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

  // Query live active tasks & recent models (read-only) to prove the session works end-to-end.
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
