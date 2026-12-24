import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import entries from "../entries.mjs";
import { clearMcpCache } from "../lib/mcp.mjs";

const byName = new Map(entries.map((entry) => [entry.name, entry]));
const FAKE_GLB = Buffer.concat([Buffer.from("glTF"), Buffer.from([2, 0, 0, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])]);
const FAKE_FBX = Buffer.from("Kaydara FBX Binary  \0");
const FAKE_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

/**
 * Local mock server enforcing the EXACT live Tripo Studio MCP (`https://msapi.tripo3d.ai/mcp`) contract:
 * MCP protocol 2025-11-25, OAuth 2.1 PKCE + DCR + refresh rotation, strict `required` / `additionalProperties: false`
 * across all Studio creation, image preprocessing, texture, topology, parts, rigging, motion, and export tools.
 */
async function startMockTripoServer() {
  const state = {
    validTokens: new Set(),
    refreshTokens: new Map(),
    codes: new Map(),
    revoked: [],
    uploads: new Map(),
    calls: [],
    taskPolls: new Map(),
    imageTasks: new Map(),
    forceNextMcp401: false,
    useSseNext: false,
    taskSeq: 0,
    rigCalls: 0,
    pbrCalls: 0,
    lastUploadAuthHeader: undefined,
    lastDownloadAuthHeader: undefined,
  };

  let origin = "";

  const GEN_COMMON_PROPS = {
    idempotency_key: { type: "string" },
    family: { type: "string", enum: ["hd", "smart_mesh"] },
    model_version: { type: "string" },
    face_limit: { type: "integer" },
    geometry_quality: { type: "string", enum: ["standard", "detailed"] },
    texture: { type: "boolean" },
    texture_mode: { type: "string", enum: ["traditional", "native"] },
    texture_quality: { type: "string", enum: ["standard", "detailed", "extreme"] },
    pbr: { type: "boolean" },
    delight: { type: "boolean" },
    quad: { type: "boolean" },
    symmetry: { type: "boolean" },
    generate_parts: { type: "boolean" },
    segmentation_granularity: { type: "string", enum: ["simple", "balanced", "detailed"] },
  };

  const TOOL_LIST_PAGE_1 = [
    {
      name: "tripo_create_image_upload_grant",
      inputSchema: { type: "object", properties: { content_type: { type: "string" }, size_bytes: { type: "integer" } }, required: ["content_type", "size_bytes"], additionalProperties: false },
    },
    {
      name: "tripo_create_model_upload_grant",
      inputSchema: { type: "object", properties: { format: { type: "string" }, size_bytes: { type: "integer" } }, required: ["format", "size_bytes"], additionalProperties: false },
    },
    {
      name: "tripo_import_model",
      inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, resource_key: { type: "string" } }, required: ["idempotency_key", "resource_key"], additionalProperties: false },
    },
    {
      name: "tripo_text_to_model",
      inputSchema: {
        type: "object",
        properties: { ...GEN_COMMON_PROPS, prompt_text: { type: "string" }, negative_prompt: { type: "string" } },
        required: ["idempotency_key", "family", "model_version", "texture", "prompt_text"],
        additionalProperties: false,
      },
    },
    {
      name: "tripo_image_to_model",
      inputSchema: {
        type: "object",
        properties: { ...GEN_COMMON_PROPS, image_key: { type: "string" } },
        required: ["idempotency_key", "family", "model_version", "texture"],
        additionalProperties: false,
      },
    },
    {
      name: "tripo_multiview_to_model",
      inputSchema: {
        type: "object",
        properties: { ...GEN_COMMON_PROPS, front: { type: "string" }, left: { type: "string" }, back: { type: "string" }, right: { type: "string" } },
        required: ["idempotency_key", "family", "model_version", "texture", "front"],
        additionalProperties: false,
      },
    },
    {
      name: "tripo_generate_multiview_images",
      inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, image_key: { type: "string" }, image_id: { type: "string" } }, required: ["idempotency_key"], additionalProperties: false },
    },
    {
      name: "tripo_split_image",
      inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, resource_key: { type: "string" }, image_id: { type: "string" } }, required: ["idempotency_key"], additionalProperties: false },
    },
    {
      name: "tripo_upscale_image",
      inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, resource_key: { type: "string" }, image_id: { type: "string" } }, required: ["idempotency_key"], additionalProperties: false },
    },
    { name: "tripo_get_image_task", inputSchema: { type: "object", properties: { task_id: { type: "string" } }, required: ["task_id"], additionalProperties: false } },
    { name: "tripo_get_image_asset", inputSchema: { type: "object", properties: { image_id: { type: "string" } }, required: ["image_id"], additionalProperties: false } },
    { name: "tripo_list_model_assets", inputSchema: { type: "object", properties: { page_size: { type: "integer" }, page_token: { type: "string" } }, additionalProperties: false } },
    { name: "tripo_get_model_asset", inputSchema: { type: "object", properties: { model_id: { type: "string" } }, required: ["model_id"], additionalProperties: false } },
    { name: "tripo_list_active_model_tasks", inputSchema: { type: "object", properties: { page_size: { type: "integer" }, page_token: { type: "string" } }, additionalProperties: false } },
    { name: "tripo_list_model_tasks", inputSchema: { type: "object", properties: { page_size: { type: "integer" }, page_token: { type: "string" } }, additionalProperties: false } },
  ];

  const TOOL_LIST_PAGE_2 = [
    { name: "tripo_get_model_task", inputSchema: { type: "object", properties: { task_id: { type: "string" } }, required: ["task_id"], additionalProperties: false } },
    { name: "tripo_cancel_model_task", inputSchema: { type: "object", properties: { task_id: { type: "string" } }, required: ["task_id"], additionalProperties: false } },
    {
      name: "tripo_export_model",
      inputSchema: {
        type: "object",
        properties: {
          idempotency_key: { type: "string" },
          source_model_id: { type: "string" },
          format: { type: "string", enum: ["glb", "fbx", "obj", "usdz", "stl", "3mf"] },
          name: { type: "string" },
          animations: { type: "array" },
          fbx_preset: { type: "string", enum: ["blender", "3dsmax", "mixamo"] },
          texture_packaging: { type: "string", enum: ["zip", "embedded"] },
          export_vertex_colors: { type: "boolean" },
          texture_size: { type: "integer" },
          pack_uv: { type: "boolean" },
          export_orientation: { type: "string" },
        },
        required: ["idempotency_key", "source_model_id", "format"],
        additionalProperties: false,
      },
    },
    { name: "tripo_get_model_export", inputSchema: { type: "object", properties: { export_id: { type: "string" } }, required: ["export_id"], additionalProperties: false } },
    {
      name: "tripo_texture_model",
      inputSchema: {
        type: "object",
        properties: {
          idempotency_key: { type: "string" },
          source_model_id: { type: "string" },
          prompt_text: { type: "string" },
          image_key: { type: "string" },
          images: { type: "object" },
          style_image_key: { type: "string" },
          part_names: { type: "array" },
          texture_mode: { type: "string", enum: ["traditional", "native"] },
          texture_quality: { type: "string", enum: ["standard", "detailed", "extreme"] },
          texture_alignment: { type: "string", enum: ["original_image", "geometry"] },
          delight: { type: "boolean" },
          texture_seed: { type: "integer" },
        },
        required: ["idempotency_key", "source_model_id", "texture_quality", "delight"],
        additionalProperties: false,
      },
    },
    { name: "tripo_texture_upscale", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" }, texture_quality: { type: "string", enum: ["detailed", "extreme"] } }, required: ["idempotency_key", "source_model_id", "texture_quality"], additionalProperties: false } },
    { name: "tripo_generate_pbr", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" } }, required: ["idempotency_key", "source_model_id"], additionalProperties: false } },
    { name: "tripo_uv_unwrap", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" } }, required: ["idempotency_key", "source_model_id"], additionalProperties: false } },
    {
      name: "tripo_smart_low_poly_model",
      inputSchema: {
        type: "object",
        properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" }, face_limit: { type: "integer" }, quad: { type: "boolean" }, do_bake: { type: "boolean" }, smart_uv: { type: "boolean" }, model_version: { type: "string" }, part_names: { type: "array" } },
        required: ["idempotency_key", "source_model_id", "quad", "do_bake"],
        additionalProperties: false,
      },
    },
    { name: "tripo_remesh_model", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" }, face_limit: { type: "integer" }, quad: { type: "boolean" } }, required: ["idempotency_key", "source_model_id", "face_limit", "quad"], additionalProperties: false } },
    { name: "tripo_segment_model", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" }, segmentation_granularity: { type: "string", enum: ["simple", "balanced", "detailed"] } }, required: ["idempotency_key", "source_model_id", "segmentation_granularity"], additionalProperties: false } },
    { name: "tripo_complete_model", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" }, part_names: { type: "array" } }, required: ["idempotency_key", "source_model_id"], additionalProperties: false } },
    { name: "tripo_rig_model", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" }, topology: { type: "string" }, spec: { type: "string" } }, required: ["idempotency_key", "source_model_id", "topology"], additionalProperties: false } },
    { name: "tripo_list_motion_presets", inputSchema: { type: "object", properties: { topology: { type: "string" }, page_size: { type: "integer" }, page_token: { type: "string" } }, additionalProperties: false } },
    { name: "tripo_retarget_model", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" }, motion_source: { type: "string", enum: ["preset", "user_generated"] }, motion_id: { type: "string" } }, required: ["idempotency_key", "source_model_id", "motion_id", "motion_source"], additionalProperties: false } },
    { name: "tripo_text_to_motion", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, segments: { type: "array" } }, required: ["idempotency_key", "segments"], additionalProperties: false } },
  ];

  const ALL_SCHEMAS = new Map([...TOOL_LIST_PAGE_1, ...TOOL_LIST_PAGE_2].map((t) => [t.name, t.inputSchema]));

  function validateStrict(name, args) {
    const schema = ALL_SCHEMAS.get(name);
    if (!schema) return `Unknown tool ${name}`;
    for (const req of schema.required ?? []) {
      if (args?.[req] === undefined) return `${name}: missing required property '${req}'`;
    }
    if (schema.additionalProperties === false && schema.properties) {
      for (const key of Object.keys(args ?? {})) {
        if (!(key in schema.properties)) return `${name}: unexpected property '${key}'`;
      }
    }
    for (const [key, prop] of Object.entries(schema.properties ?? {})) {
      if (args?.[key] !== undefined && prop.enum && !prop.enum.includes(args[key])) {
        return `${name}: invalid value '${args[key]}' for '${key}' (allowed: ${prop.enum.join(", ")})`;
      }
    }
    return null;
  }

  const readBody = (req) =>
    new Promise((resolve) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => resolve(Buffer.concat(chunks)));
    });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", origin || "http://127.0.0.1");

    if (url.pathname === "/.well-known/oauth-protected-resource/mcp") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: ["openid", "offline_access", "asset:create", "billing:read"] }));
    }

    if (url.pathname === "/.well-known/oauth-authorization-server") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(
        JSON.stringify({
          issuer: origin,
          authorization_endpoint: `${origin}/oauth2/auth`,
          token_endpoint: `${origin}/oauth2/token`,
          registration_endpoint: `${origin}/oauth2/register`,
          revocation_endpoint: `${origin}/oauth2/revoke`,
          code_challenge_methods_supported: ["S256"],
        }),
      );
    }

    if (url.pathname === "/oauth2/register" && req.method === "POST") {
      const body = JSON.parse((await readBody(req)).toString("utf8"));
      res.writeHead(201, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ client_id: "dcr_mock_client", redirect_uris: body.redirect_uris }));
    }

    if (url.pathname === "/oauth2/auth" && req.method === "GET") {
      const st = url.searchParams.get("state") ?? "";
      assert.ok(st.length >= 8, "OAuth state must be at least 8 characters long");
      const code = `code_${++state.taskSeq}`;
      state.codes.set(code, {
        challenge: url.searchParams.get("code_challenge"),
        redirectUri: url.searchParams.get("redirect_uri"),
        clientId: url.searchParams.get("client_id"),
      });
      const redirect = new URL(url.searchParams.get("redirect_uri"));
      redirect.searchParams.set("code", code);
      redirect.searchParams.set("state", st);
      res.writeHead(302, { Location: redirect.toString() });
      return res.end();
    }

    if (url.pathname === "/oauth2/token" && req.method === "POST") {
      const params = new URLSearchParams((await readBody(req)).toString("utf8"));
      const grantType = params.get("grant_type");
      if (grantType === "authorization_code") {
        const record = state.codes.get(params.get("code"));
        if (!record) return res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "invalid_grant" }));
        const computed = createHash("sha256").update(params.get("code_verifier") ?? "").digest("base64url");
        assert.equal(computed, record.challenge, "PKCE S256 verifier must match challenge");
        state.codes.delete(params.get("code"));
        const access = `access_${++state.taskSeq}`;
        const refresh = `refresh_${state.taskSeq}`;
        state.validTokens.add(access);
        state.refreshTokens.set(refresh, record.clientId);
        return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ access_token: access, refresh_token: refresh, expires_in: 3600, token_type: "Bearer" }));
      }
      if (grantType === "refresh_token") {
        const oldRefresh = params.get("refresh_token");
        if (!state.refreshTokens.has(oldRefresh)) return res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "invalid_grant" }));
        const access = `access_refreshed_${++state.taskSeq}`;
        const nextRefresh = `refresh_rotated_${state.taskSeq}`;
        state.validTokens.add(access);
        state.refreshTokens.delete(oldRefresh);
        state.refreshTokens.set(nextRefresh, params.get("client_id"));
        return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ access_token: access, refresh_token: nextRefresh, expires_in: 3600, token_type: "Bearer" }));
      }
      return res.writeHead(400).end();
    }

    if (url.pathname === "/oauth2/revoke" && req.method === "POST") {
      const params = new URLSearchParams((await readBody(req)).toString("utf8"));
      state.revoked.push(params.get("token"));
      return res.writeHead(200).end();
    }

    if (url.pathname.startsWith("/upload/") && req.method === "PUT") {
      state.lastUploadAuthHeader = req.headers.authorization;
      const bytes = await readBody(req);
      state.uploads.set(url.pathname, { bytes, headers: req.headers });
      return res.writeHead(200).end("ok");
    }

    if (url.pathname.startsWith("/download/") && req.method === "GET") {
      state.lastDownloadAuthHeader = req.headers.authorization;
      if (url.pathname.endsWith(".png")) return res.writeHead(200, { "Content-Type": "image/png" }).end(FAKE_PNG);
      if (url.pathname.endsWith(".fbx")) return res.writeHead(200, { "Content-Type": "application/octet-stream" }).end(FAKE_FBX);
      return res.writeHead(200, { "Content-Type": "model/gltf-binary" }).end(FAKE_GLB);
    }

    if (url.pathname === "/mcp" && req.method === "POST") {
      const protoHeader = req.headers["mcp-protocol-version"];
      if (protoHeader && !["2025-11-25", "2026-07-28"].includes(String(protoHeader))) {
        return res.writeHead(400).end("Bad Request: Unsupported protocol version");
      }
      const auth = String(req.headers.authorization ?? "");
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      if (state.forceNextMcp401) {
        state.forceNextMcp401 = false;
        return res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "token_expired" }));
      }
      if (!state.validTokens.has(token)) {
        return res.writeHead(401, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "authorization_required" }));
      }
      const rpc = JSON.parse((await readBody(req)).toString("utf8"));
      if (rpc.id === undefined) return res.writeHead(202).end();

      const sendRpc = (result) => {
        const body = JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result });
        if (state.useSseNext) {
          state.useSseNext = false;
          return res.writeHead(200, { "Content-Type": "text/event-stream", "Mcp-Session-Id": "sess-mock-1" }).end(`event: message\ndata: ${body}\n\n`);
        }
        return res.writeHead(200, { "Content-Type": "application/json", "Mcp-Session-Id": "sess-mock-1" }).end(body);
      };

      if (rpc.method === "initialize") {
        return sendRpc({ protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "mock-tripo-studio", version: "1.0.0" } });
      }
      if (rpc.method === "tools/list") {
        if (rpc.params?.cursor === "page-2") return sendRpc({ tools: TOOL_LIST_PAGE_2 });
        return sendRpc({ tools: TOOL_LIST_PAGE_1, nextCursor: "page-2" });
      }
      if (rpc.method === "tools/call") {
        const { name, arguments: args } = rpc.params;
        const schemaErr = validateStrict(name, args);
        if (schemaErr) return sendRpc({ isError: true, content: [{ type: "text", text: schemaErr }] });
        state.calls.push({ name, args });
        const okJson = (obj) => sendRpc({ structuredContent: obj, content: [{ type: "text", text: JSON.stringify(obj) }] });

        switch (name) {
          case "tripo_list_model_assets":
            return okJson({ models: [{ model_id: "m1", name: "Knight" }, { model_id: "m2", name: "Chest" }, { model_id: "m3", name: "Hero" }] });
          case "tripo_get_model_asset":
            return okJson({ model_id: args.model_id, parts_known: true, part_names: ["head", "hair", "skirt"] });
          case "tripo_list_active_model_tasks":
          case "tripo_list_model_tasks":
            return okJson({ tasks: [] });
          case "tripo_cancel_model_task":
            return okJson({ task_id: args.task_id, status: "cancelled" });
          case "tripo_create_image_upload_grant": {
            const key = `img_key_${++state.taskSeq}`;
            return okJson({ object_key: key, upload_grant: { upload_url: `${origin}/upload/${key}`, required_headers: { "x-tripo-grant": "yes" } } });
          }
          case "tripo_create_model_upload_grant": {
            const key = `mdl_key_${++state.taskSeq}`;
            return okJson({ object_key: key, upload_grant: { upload_url: `${origin}/upload/${key}`, required_headers: { "x-tripo-grant": "yes" } } });
          }
          case "tripo_import_model":
            return okJson({ model_id: `mdl_imported_${++state.taskSeq}` });
          case "tripo_generate_multiview_images": {
            const tid = `itask_mv_${++state.taskSeq}`;
            state.imageTasks.set(tid, ["img_front", "img_left", "img_back", "img_right"]);
            return okJson({ task_id: tid });
          }
          case "tripo_split_image": {
            const tid = `itask_split_${++state.taskSeq}`;
            state.imageTasks.set(tid, ["img_crop_1", "img_crop_2", "img_crop_3"]);
            return okJson({ task_id: tid });
          }
          case "tripo_upscale_image": {
            const tid = `itask_up_${++state.taskSeq}`;
            state.imageTasks.set(tid, ["img_upscaled_1"]);
            return okJson({ task_id: tid });
          }
          case "tripo_get_image_task":
            return okJson({ task: { task_id: args.task_id, status: "success", progress: 100, image_ids: state.imageTasks.get(args.task_id) ?? ["img_1"] } });
          case "tripo_get_image_asset": {
            const view = args.image_id.replace(/^img_/, "");
            return okJson({ image_id: args.image_id, result_key: view, download_url: `${origin}/download/${args.image_id}.png` });
          }
          case "tripo_text_to_model":
          case "tripo_image_to_model":
          case "tripo_multiview_to_model":
          case "tripo_texture_model":
          case "tripo_texture_upscale":
          case "tripo_uv_unwrap":
          case "tripo_smart_low_poly_model":
          case "tripo_remesh_model":
          case "tripo_segment_model":
          case "tripo_complete_model": {
            const tid = `task_${name}_${++state.taskSeq}`;
            state.taskPolls.set(tid, { count: 0, modelId: `mdl_${state.taskSeq}` });
            return okJson({ task_id: tid });
          }
          case "tripo_text_to_motion": {
            const tid = `task_t2m_${++state.taskSeq}`;
            state.taskPolls.set(tid, { count: 0, motionId: `mot_${state.taskSeq}` });
            return okJson({ task_id: tid });
          }
          case "tripo_generate_pbr": {
            state.pbrCalls++;
            const tid = `task_pbr_${++state.taskSeq}`;
            state.taskPolls.set(tid, { count: 0, modelId: `mdl_pbr_${state.taskSeq}` });
            return okJson({ task_id: tid });
          }
          case "tripo_rig_model": {
            state.rigCalls++;
            const tid = `task_rig_${++state.taskSeq}`;
            state.taskPolls.set(tid, { count: 0, modelId: `mdl_rig_${state.taskSeq}` });
            return okJson({ task_id: tid });
          }
          case "tripo_list_motion_presets":
            return okJson({
              presets: [
                { motion_id: "preset:biped:idle", title: "Idle", action_type: "idle" },
                { motion_id: "preset:biped:walk", title: "Walk", action_type: "walk" },
              ],
            });
          case "tripo_retarget_model": {
            const tid = `task_ret_${++state.taskSeq}`;
            state.taskPolls.set(tid, { count: 0, modelId: args.source_model_id });
            return okJson({ task_id: tid });
          }
          case "tripo_get_model_task": {
            const tracker = state.taskPolls.get(args.task_id) ?? { count: 1, modelId: "mdl_default" };
            tracker.count++;
            if (tracker.count === 1) return okJson({ task: { task_id: args.task_id, status: "running", progress: 50 } });
            return okJson({
              task: {
                task_id: args.task_id,
                status: "success",
                progress: 100,
                ...(tracker.modelId ? { model_ids: [tracker.modelId] } : {}),
                ...(tracker.motionId ? { motion_id: tracker.motionId } : {}),
              },
            });
          }
          case "tripo_export_model":
            return okJson({ task: { status: "success", export_id: `exp_${args.format}_${++state.taskSeq}` } });
          case "tripo_get_model_export": {
            const ext = String(args.export_id).includes("_fbx_") ? "fbx" : "glb";
            return okJson({ download_url: `${origin}/download/${args.export_id}.${ext}` });
          }
          default:
            return sendRpc({ isError: true, content: [{ type: "text", text: `Unhandled ${name}` }] });
        }
      }
    }

    res.writeHead(404).end();
  });

  const port = await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
  origin = `http://127.0.0.1:${port}`;
  return { origin, state, close: () => new Promise((resolve) => server.close(() => resolve())) };
}

function makeHost({ dataDir, projectDir }) {
  const saved = [];
  const progresses = [];
  const controller = new AbortController();
  return {
    saved,
    progresses,
    controller,
    host: {
      data: dataDir,
      project: projectDir,
      signal: controller.signal,
      progress: (message, fraction) => progresses.push({ message, fraction }),
      fetch: (url, init = {}) => fetch(url, { method: init.method ?? "GET", headers: init.headers, body: init.body }),
      read: async (rel) => readFileSync(path.join(projectDir, rel)),
      save: async (name, bytes) => {
        const full = path.join(projectDir, ".ohmygame", "media", "plugins", "tripo-studio", name);
        mkdirSync(path.dirname(full), { recursive: true });
        writeFileSync(full, bytes);
        saved.push({ name, full, bytes: Buffer.from(bytes) });
        return full;
      },
    },
  };
}

test("Tripo Studio v0.2.0 full official workflow parity: OAuth PKCE, 4-view/split/upscale, HD detailed/Texture 4.0/delight, retopo/parts/rig/motion/6-format export", async () => {
  clearMcpCache();
  const mock = await startMockTripoServer();
  const temp = mkdtempSync(path.join(os.tmpdir(), "tripo-studio-test-"));
  const dataDir = path.join(temp, "data");
  const projectDir = path.join(temp, "game");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(projectDir, { recursive: true });
  writeFileSync(path.join(dataDir, "endpoint.json"), JSON.stringify({ mcpUrl: `${mock.origin}/mcp` }));
  writeFileSync(path.join(projectDir, "ref.png"), FAKE_PNG);
  writeFileSync(path.join(projectDir, "front.png"), FAKE_PNG);
  writeFileSync(path.join(projectDir, "left.png"), FAKE_PNG);
  writeFileSync(path.join(projectDir, "back.png"), FAKE_PNG);
  writeFileSync(path.join(projectDir, "hero.glb"), FAKE_GLB);

  try {
    const ctx = makeHost({ dataDir, projectDir });

    // 1. OAuth 2.1 PKCE login via short /start loopback redirect
    const before = await byName.get("status").run({}, ctx.host);
    assert.equal(before.data.signedIn, false);
    const loginPromise = byName.get("login").run({}, ctx.host);
    let authUrl;
    for (let i = 0; i < 40 && !authUrl; i++) {
      await new Promise((r) => setTimeout(r, 25));
      const p = ctx.progresses.find((each) => each.message.includes("http://"));
      if (p) authUrl = /https?:\/\/\S+/.exec(p.message)?.[0];
    }
    assert.ok(authUrl && /^http:\/\/127\.0\.0\.1:\d+\/start$/.test(authUrl));
    assert.equal((await fetch(authUrl, { redirect: "follow" })).status, 200);
    assert.equal((await loginPromise).data.signedIn, true);
    if (process.platform !== "win32") assert.equal(statSync(path.join(dataDir, "auth.json")).mode & 0o777, 0o600);

    // 2. Session overview over SSE + transparent 401 refresh
    mock.state.forceNextMcp401 = true;
    mock.state.useSseNext = true;
    const overview = await byName.get("balance").run({}, ctx.host);
    assert.equal(overview.data.toolCount, 31);
    assert.equal(overview.data.recentModels, 3);

    // 3. Stage local image (workbench drag-drop), generate 4 views, split sheet, upscale image
    const staged = await byName.get("stage_image").run({ name: "My Sheet.png", base64: `data:image/png;base64,${FAKE_PNG.toString("base64")}` }, ctx.host);
    assert.ok(staged.data.path.endsWith(".png"));

    const mvImgs = await byName.get("multiview_images").run({ file: "ref.png" }, ctx.host);
    assert.equal(mvImgs.data.views.length, 4);
    assert.ok(mvImgs.data.viewMap.front && mvImgs.data.viewMap.left && mvImgs.data.viewMap.back && mvImgs.data.viewMap.right);
    assert.ok(mvImgs.text.includes("front:") && mvImgs.text.includes("back:"), "multiview_images text must list saved view paths for agents");

    const split = await byName.get("split_image").run({ file: "ref.png" }, ctx.host);
    assert.equal(split.data.images.length, 3);
    assert.ok(split.text.includes("tripo-split-"), "split_image text must list saved crop paths for agents");

    const upscaled = await byName.get("upscale_image").run({ file: "ref.png" }, ctx.host);
    assert.ok(upscaled.data.image.path.endsWith(".png"));

    // 4. HD v3.5 Detailed omits face_limit by default (official native 5M high-poly!), sends geometry_quality + texture_mode + delight + negative_prompt
    const hdRes = await byName.get("model").run({
      prompt: "anime mecha knight",
      negativePrompt: "blurry",
      model: "v3.5-20261108",
      geometryQuality: "detailed",
      textureMode: "traditional",
      textureResolution: "4K",
      pbr: true,
      delight: true,
    }, ctx.host);
    assert.ok(hdRes.text.includes(`(modelId: ${hdRes.data.modelId})`), "model text must include modelId for agent chaining");
    const hdCall = mock.state.calls.find((c) => c.name === "tripo_text_to_model");
    assert.equal("face_limit" in hdCall.args, false, "omitting faces must preserve Tripo Studio's native high-poly default");
    assert.equal(hdCall.args.geometry_quality, "detailed");
    assert.equal(hdCall.args.texture_mode, "traditional");
    assert.equal(hdCall.args.texture_quality, "detailed");
    assert.equal(hdCall.args.delight, true);
    assert.equal(hdCall.args.negative_prompt, "blurry");

    // 5. Texture 4.0 Native enforces standard (2K) and generateParts forces texture=false
    await byName.get("model").run({ prompt: "seamless rock", model: "v3.5-20261108", textureMode: "native", textureResolution: "8K" }, ctx.host);
    const nativeCall = mock.state.calls.filter((c) => c.name === "tripo_text_to_model").at(-1);
    assert.equal(nativeCall.args.texture_mode, "native");
    assert.equal(nativeCall.args.texture_quality, "standard");

    await byName.get("model").run({ prompt: "segmented robot", model: "v3.5-20261108", generateParts: true, segmentationGranularity: "detailed", texture: true, pbr: true }, ctx.host);
    const partsCall = mock.state.calls.filter((c) => c.name === "tripo_text_to_model").at(-1);
    assert.equal(partsCall.args.generate_parts, true);
    assert.equal(partsCall.args.segmentation_granularity, "detailed");
    assert.equal(partsCall.args.texture, false);
    assert.equal("pbr" in partsCall.args, false);

    // 6. Smart Mesh P2 symmetry + explicit named multi-view (front + left + back)
    await byName.get("model").run({ front: "front.png", left: "left.png", back: "back.png", model: "P2", symmetry: true, faces: 6000 }, ctx.host);
    const mvCall = mock.state.calls.find((c) => c.name === "tripo_multiview_to_model");
    assert.ok(mvCall.args.front && mvCall.args.left && mvCall.args.back);
    assert.equal(mvCall.args.model_version, "Nexus-v2.0-20260801");
    assert.equal(mvCall.args.symmetry, true);
    assert.equal(mvCall.args.face_limit, 6000);

    // 7. Retexture (Texture 4.0 + delight + style + PBR), Texture Upscale 8K, PBR, UV Unwrap
    await byName.get("retexture").run({ file: "hero.glb", prompt: "cel shaded", styleImage: "ref.png", textureMode: "traditional", textureResolution: "4K", delight: true, pbr: true, partNames: ["hair"] }, ctx.host);
    const rtCall = mock.state.calls.find((c) => c.name === "tripo_texture_model");
    assert.equal(rtCall.args.delight, true);
    assert.equal(rtCall.args.texture_mode, "traditional");
    assert.deepEqual(rtCall.args.part_names, ["hair"]);
    assert.ok(rtCall.args.style_image_key);
    assert.equal(mock.state.pbrCalls, 1);

    await byName.get("upscale_texture").run({ file: "hero.glb", textureResolution: "8K" }, ctx.host);
    assert.ok(mock.state.calls.some((c) => c.name === "tripo_texture_upscale" && c.args.texture_quality === "extreme"));
    await byName.get("pbr").run({ file: "hero.glb" }, ctx.host);
    await byName.get("uv").run({ file: "hero.glb" }, ctx.host);
    assert.ok(mock.state.calls.some((c) => c.name === "tripo_uv_unwrap"));

    // 8. Smart Low-Poly P2.0 (20k quads!), Remesh, Segment (returns partNames), Complete
    await byName.get("lowpoly").run({ file: "hero.glb", model: "P2.0", faces: 20_000, quad: true, smartUv: true }, ctx.host);
    const lpCall = mock.state.calls.find((c) => c.name === "tripo_smart_low_poly_model");
    assert.equal(lpCall.args.model_version, "P-v4.0-20261209");
    assert.equal(lpCall.args.quad, true);

    await byName.get("remesh").run({ file: "hero.glb", faces: 12_000, quad: true }, ctx.host);
    assert.ok(mock.state.calls.some((c) => c.name === "tripo_remesh_model" && c.args.face_limit === 12_000));

    const seg = await byName.get("segment").run({ file: "hero.glb", granularity: "detailed" }, ctx.host);
    assert.deepEqual(seg.data.partNames, ["head", "hair", "skirt"]);
    await byName.get("complete").run({ modelId: seg.data.modelId, partNames: ["hair"] }, ctx.host);
    assert.ok(mock.state.calls.some((c) => c.name === "tripo_complete_model" && c.args.part_names?.[0] === "hair"));

    // 9. Rig reuse + preset animate + Text-to-Motion (user_generated retarget!)
    const presets = await byName.get("presets").run({ topology: "biped" }, ctx.host);
    assert.equal(presets.data.count, 2);

    const anim = await byName.get("animate").run({ file: "hero.glb", moves: ["idle", "walk"] }, ctx.host);
    assert.equal(anim.data.reusedRig, false);
    assert.equal(mock.state.rigCalls, 1);

    const mot = await byName.get("motion").run({ file: "hero.glb", segments: [{ prompt: "Spin and bow", durationSeconds: 4 }] }, ctx.host);
    assert.equal(mot.data.reusedRig, true);
    assert.equal(mock.state.rigCalls, 1);
    assert.ok(mock.state.calls.some((c) => c.name === "tripo_retarget_model" && c.args.motion_source === "user_generated"));

    // 10. Multi-format FBX export + Cloud library + Logout
    const exp = await byName.get("export").run({ modelId: "m1", format: "fbx", fbxPreset: "blender", textureSize: 4096, packUv: true }, ctx.host);
    assert.equal(exp.data.ext, "fbx");
    const assets = await byName.get("assets").run({ pageSize: 10 }, ctx.host);
    assert.equal(assets.data.count, 3);

    await byName.get("logout").run({}, ctx.host);
    assert.equal(mock.state.revoked.length, 1);
  } finally {
    await mock.close();
    rmSync(temp, { recursive: true, force: true });
  }
});
