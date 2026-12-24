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
const FAKE_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

/**
 * Local mock server enforcing the EXACT live Tripo Studio MCP (`https://msapi.tripo3d.ai/mcp`) contract:
 * MCP protocol 2025-11-25, OAuth 2.1 PKCE + DCR + refresh rotation, strict `required` / `additionalProperties: false`
 * tool schemas (`idempotency_key`, `prompt_text`, `resource_key`, `texture_quality`, `delight`, `do_bake`, etc.).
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
    forceNextMcp401: false,
    useSseNext: false,
    taskSeq: 0,
    rigCalls: 0,
    pbrCalls: 0,
    lastUploadAuthHeader: undefined,
    lastDownloadAuthHeader: undefined,
  };

  let origin = "";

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
        properties: {
          idempotency_key: { type: "string" },
          prompt_text: { type: "string" },
          family: { type: "string", enum: ["hd", "smart_mesh"] },
          model_version: { type: "string" },
          face_limit: { type: "integer" },
          texture: { type: "boolean" },
          pbr: { type: "boolean" },
          quad: { type: "boolean" },
          texture_quality: { type: "string", enum: ["standard", "detailed", "extreme"] },
        },
        required: ["idempotency_key", "family", "model_version", "texture", "prompt_text"],
        additionalProperties: false,
      },
    },
    {
      name: "tripo_image_to_model",
      inputSchema: {
        type: "object",
        properties: {
          idempotency_key: { type: "string" },
          image_key: { type: "string" },
          family: { type: "string", enum: ["hd", "smart_mesh"] },
          model_version: { type: "string" },
          face_limit: { type: "integer" },
          texture: { type: "boolean" },
          pbr: { type: "boolean" },
          quad: { type: "boolean" },
          texture_quality: { type: "string", enum: ["standard", "detailed", "extreme"] },
        },
        required: ["idempotency_key", "family", "model_version", "texture"],
        additionalProperties: false,
      },
    },
    {
      name: "tripo_multiview_to_model",
      inputSchema: {
        type: "object",
        properties: {
          idempotency_key: { type: "string" },
          front: { type: "string" },
          left: { type: "string" },
          back: { type: "string" },
          right: { type: "string" },
          family: { type: "string", enum: ["hd", "smart_mesh"] },
          model_version: { type: "string" },
          face_limit: { type: "integer" },
          texture: { type: "boolean" },
          pbr: { type: "boolean" },
          quad: { type: "boolean" },
          texture_quality: { type: "string", enum: ["standard", "detailed", "extreme"] },
        },
        required: ["idempotency_key", "family", "model_version", "texture", "front"],
        additionalProperties: false,
      },
    },
    { name: "tripo_list_model_assets", inputSchema: { type: "object", properties: { page_size: { type: "integer" }, page_token: { type: "string" } }, additionalProperties: false } },
    { name: "tripo_list_active_model_tasks", inputSchema: { type: "object", properties: { page_size: { type: "integer" }, page_token: { type: "string" } }, additionalProperties: false } },
  ];

  const TOOL_LIST_PAGE_2 = [
    { name: "tripo_get_model_task", inputSchema: { type: "object", properties: { task_id: { type: "string" } }, required: ["task_id"], additionalProperties: false } },
    { name: "tripo_cancel_model_task", inputSchema: { type: "object", properties: { task_id: { type: "string" } }, required: ["task_id"], additionalProperties: false } },
    { name: "tripo_export_model", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" }, format: { type: "string" }, animations: { type: "array" } }, required: ["idempotency_key", "source_model_id", "format"], additionalProperties: false } },
    { name: "tripo_get_model_export", inputSchema: { type: "object", properties: { export_id: { type: "string" } }, required: ["export_id"], additionalProperties: false } },
    { name: "tripo_texture_model", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" }, prompt_text: { type: "string" }, image_key: { type: "string" }, texture_quality: { type: "string", enum: ["standard", "detailed", "extreme"] }, delight: { type: "boolean" } }, required: ["idempotency_key", "source_model_id", "texture_quality", "delight"], additionalProperties: false } },
    { name: "tripo_generate_pbr", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" } }, required: ["idempotency_key", "source_model_id"], additionalProperties: false } },
    { name: "tripo_smart_low_poly_model", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" }, face_limit: { type: "integer" }, quad: { type: "boolean" }, do_bake: { type: "boolean" }, smart_uv: { type: "boolean" } }, required: ["idempotency_key", "source_model_id", "quad", "do_bake"], additionalProperties: false } },
    { name: "tripo_rig_model", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" }, topology: { type: "string" }, spec: { type: "string" } }, required: ["idempotency_key", "source_model_id", "topology"], additionalProperties: false } },
    { name: "tripo_list_motion_presets", inputSchema: { type: "object", properties: { topology: { type: "string" }, page_size: { type: "integer" }, page_token: { type: "string" } }, additionalProperties: false } },
    { name: "tripo_retarget_model", inputSchema: { type: "object", properties: { idempotency_key: { type: "string" }, source_model_id: { type: "string" }, motion_source: { type: "string" }, motion_id: { type: "string" } }, required: ["idempotency_key", "source_model_id", "motion_id", "motion_source"], additionalProperties: false } },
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
      return res.writeHead(200, { "Content-Type": "model/gltf-binary" }).end(FAKE_GLB);
    }

    if (url.pathname === "/mcp" && req.method === "POST") {
      const protoHeader = req.headers["mcp-protocol-version"];
      if (protoHeader && !["2025-11-25", "2026-07-28"].includes(String(protoHeader))) {
        return res.writeHead(400).end("Bad Request: Unsupported protocol version (supported versions: 2026-07-28,2025-11-25)");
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
            return okJson({ models: [{ model_id: "m1" }, { model_id: "m2" }, { model_id: "m3" }] });
          case "tripo_list_active_model_tasks":
            return okJson({ tasks: [] });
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
          case "tripo_text_to_model":
          case "tripo_image_to_model":
          case "tripo_multiview_to_model":
          case "tripo_texture_model":
          case "tripo_smart_low_poly_model": {
            const tid = `task_${name}_${++state.taskSeq}`;
            state.taskPolls.set(tid, { count: 0, modelId: `mdl_${state.taskSeq}` });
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
            return okJson({ task: { task_id: args.task_id, status: "success", progress: 100, model_ids: [tracker.modelId] } });
          }
          case "tripo_export_model":
            return okJson({ task: { status: "success", export_id: `exp_${++state.taskSeq}` } });
          case "tripo_get_model_export":
            return okJson({ download_url: `${origin}/download/${args.export_id}.glb` });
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
        const full = path.join(projectDir, ".ohmygame", "media", name);
        mkdirSync(path.dirname(full), { recursive: true });
        writeFileSync(full, bytes);
        saved.push({ name, full, bytes: Buffer.from(bytes) });
        return full;
      },
    },
  };
}

test("Tripo Studio end-to-end strict live MCP 2025-11-25 contract, OAuth PKCE /start, Canvas 3D gen, file tools, rig reuse, and logout", async () => {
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
  writeFileSync(path.join(projectDir, "hero.glb"), FAKE_GLB);

  try {
    const ctx = makeHost({ dataDir, projectDir });

    // 1. Before sign-in
    const before = await byName.get("status").run({}, ctx.host);
    assert.equal(before.data.signedIn, false);

    // 2. OAuth 2.1 PKCE login via short /start loopback redirect
    const loginPromise = byName.get("login").run({}, ctx.host);
    let authUrl;
    for (let i = 0; i < 40 && !authUrl; i++) {
      await new Promise((r) => setTimeout(r, 25));
      const p = ctx.progresses.find((each) => each.message.includes("http://"));
      if (p) authUrl = /https?:\/\/\S+/.exec(p.message)?.[0];
    }
    assert.ok(authUrl && /^http:\/\/127\.0\.0\.1:\d+\/start$/.test(authUrl), "must emit short loopback /start URL");
    const browserRes = await fetch(authUrl, { redirect: "follow" });
    assert.equal(browserRes.status, 200);
    const loginResult = await loginPromise;
    assert.equal(loginResult.data.signedIn, true);
    if (process.platform !== "win32") {
      assert.equal(statSync(path.join(dataDir, "auth.json")).mode & 0o777, 0o600);
    }

    // 3. Session overview over SSE + transparent 401 refresh
    mock.state.forceNextMcp401 = true;
    mock.state.useSseNext = true;
    const overview = await byName.get("balance").run({}, ctx.host);
    assert.equal(overview.data.toolCount, 18);
    assert.equal(overview.data.recentModels, 3);
    assert.equal(overview.data.activeTasks, 0);

    // 4. Text-to-3D with Smart Mesh P2 alias -> exact Nexus-v2.0-20260801 + prompt_text + idempotency_key + texture_quality
    const genP2 = await byName.get("model").run({ prompt: "low poly chest", model: "P2", faces: 4000, texture: true, pbr: true, textureResolution: "4K" }, ctx.host);
    assert.equal(genP2.data.model, "Nexus-v2.0-20260801");
    assert.equal(ctx.saved.length, 1);
    assert.equal(mock.state.lastDownloadAuthHeader, undefined);
    const p2Call = mock.state.calls.find((c) => c.name === "tripo_text_to_model");
    assert.equal(p2Call.args.prompt_text, "low poly chest");
    assert.equal(p2Call.args.model_version, "Nexus-v2.0-20260801");
    assert.equal(p2Call.args.family, "smart_mesh");
    assert.equal(p2Call.args.texture_quality, "detailed");
    assert.equal(p2Call.args.pbr, true);
    assert.ok(p2Call.args.idempotency_key);

    // 5. Texture-off on HD v3.5 strictly omits pbr, texture_quality, and quad!
    await byName.get("model").run({ prompt: "untextured sword", model: "v3.5-20261108", texture: false, pbr: true, quad: true }, ctx.host);
    const v35Call = mock.state.calls.filter((c) => c.name === "tripo_text_to_model").at(-1);
    assert.equal("pbr" in v35Call.args, false, "pbr must be omitted when texture=false");
    assert.equal("texture_quality" in v35Call.args, false, "texture_quality must be omitted when texture=false");
    assert.equal("quad" in v35Call.args, false, "quad must be omitted on triangle-only HD v3.5");

    // 6. Single-image and multi-view image-to-3D
    await byName.get("model").run({ images: ["ref.png"], model: "v3.5-20261108" }, ctx.host);
    assert.equal(mock.state.lastUploadAuthHeader, undefined);
    assert.ok(mock.state.calls.some((c) => c.name === "tripo_image_to_model" && c.args.image_key && c.args.idempotency_key));

    await byName.get("model").run({ images: ["front.png", "left.png"], model: "v3.5-20261108" }, ctx.host);
    const mvCall = mock.state.calls.find((c) => c.name === "tripo_multiview_to_model");
    assert.ok(mvCall.args.front && mvCall.args.left && mvCall.args.idempotency_key);

    // 7. Retexture with PBR chains tripo_texture_model (delight=false, prompt_text) -> tripo_generate_pbr
    await byName.get("retexture").run({ file: "hero.glb", prompt: "weathered bronze", pbr: true }, ctx.host);
    assert.ok(mock.state.calls.some((c) => c.name === "tripo_texture_model" && c.args.prompt_text === "weathered bronze" && c.args.delight === false));
    assert.equal(mock.state.pbrCalls, 1);

    // 8. Smart Low-Poly passes required do_bake + quad + idempotency_key
    await byName.get("lowpoly").run({ file: "hero.glb", faces: 3000, quad: true, smartUv: true }, ctx.host);
    const lpCall = mock.state.calls.find((c) => c.name === "tripo_smart_low_poly_model");
    assert.equal(lpCall.args.do_bake, true);
    assert.equal(lpCall.args.quad, true);
    assert.equal(lpCall.args.smart_uv, true);

    // 9. Animate rigs once and reuses cached rig on second run
    const anim1 = await byName.get("animate").run({ file: "hero.glb", moves: ["idle", "walk"] }, ctx.host);
    assert.equal(anim1.data.reusedRig, false);
    assert.deepEqual(anim1.data.motionIds, ["preset:biped:idle", "preset:biped:walk"]);
    assert.equal(mock.state.rigCalls, 1);

    const anim2 = await byName.get("animate").run({ file: "hero.glb", moves: ["idle"] }, ctx.host);
    assert.equal(anim2.data.reusedRig, true);
    assert.equal(mock.state.rigCalls, 1);

    // 10. Logout
    await byName.get("logout").run({}, ctx.host);
    assert.equal(mock.state.revoked.length, 1);
  } finally {
    await mock.close();
    rmSync(temp, { recursive: true, force: true });
  }
});
