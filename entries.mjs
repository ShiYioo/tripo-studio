// OhMyGame plugin entries for Tripo Studio (https://msapi.tripo3d.ai/mcp):
// native Canvas `model-3d` generation (`provides: "3d"`), 3D file actions, account balance, and OAuth 2.1 login.
import { clearMcpCache, TripoMcpClient } from "./lib/mcp.mjs";
import { completeLogin, getAuthStatus, loginFlow, logoutFlow } from "./lib/oauth.mjs";
import { animateModel, generateModel, getBalance, lowpolyModel, MODELS, retextureModel, RIG_SPECS, RIG_TOPOLOGIES } from "./lib/tripo.mjs";

export default [
  {
    name: "model",
    command: ["3d"],
    summary: "Make a 3D model (GLB) on Canvas using your Tripo Studio subscription credits",
    description:
      "Generates a GLB model from text, one picture, or up to four views (front, left, back, right) through Tripo Studio MCP using your personal Tripo Studio subscription credits (no developer API key required).",
    risk: "paid",
    scope: "project",
    provides: "3d",
    positional: ["prompt"],
    input: {
      type: "object",
      properties: {
        prompt: { type: "string", minLength: 1, maxLength: 1024, description: "What to generate when no reference image is given" },
        model: {
          anyOf: Object.entries(MODELS).map(([id, spec]) => ({ const: id, title: spec.title })),
          default: "v3.5-20261108",
          description: "Tripo Studio model version",
        },
        images: {
          type: "array",
          items: { type: "string", minLength: 1 },
          minItems: 1,
          maxItems: 4,
          description: "One reference picture, or up to four views in order front, left, back, right",
        },
        faces: { type: "integer", minimum: 500, maximum: 2_000_000, description: "Target face limit; defaults per model" },
        texture: { type: "boolean", default: true, description: "Generate textures" },
        pbr: { type: "boolean", default: false, description: "Generate PBR metallic/roughness/normal maps" },
        textureResolution: { enum: ["2K", "4K", "8K"], default: "2K", description: "Texture detail level (2K standard, 4K detailed, 8K extreme)" },
        quad: { type: "boolean", default: false, description: "Prefer quad topology (ignored on triangle-only models)" },
      },
      allOf: Object.entries(MODELS).map(([id, spec]) => ({
        if: { properties: { model: { const: id } }, required: ["model"] },
        then: {
          properties: {
            faces: { minimum: spec.faces[0], maximum: spec.faces[1], default: spec.faces[2] },
          },
        },
      })),
    },
    async run(input, host) {
      return generateModel(host, input);
    },
  },
  {
    name: "retexture",
    command: ["retexture"],
    summary: "Retexture an existing 3D model (GLB) with Tripo Studio credits",
    description: "Uploads a project .glb (or references a Tripo Studio modelId) and generates new textures from a text prompt or reference picture.",
    risk: "paid",
    scope: "project",
    tool: { media: ["3d"], title: { en: "Retexture (Tripo Studio)", "zh-CN": "重绘贴图 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source .glb model in the project" },
        modelId: { type: "string", minLength: 1, description: "Existing Tripo Studio model ID instead of a local file" },
        prompt: { type: "string", minLength: 1, maxLength: 1024, description: "Text prompt describing the new texture" },
        image: { type: "string", minLength: 1, description: "Reference picture in the project (PNG/JPEG/WebP)" },
        textureResolution: { enum: ["2K", "4K", "8K"], default: "2K", description: "Output texture detail level" },
        pbr: { type: "boolean", default: false, description: "Generate PBR material maps" },
      },
    },
    async run(input, host) {
      return retextureModel(host, input);
    },
  },
  {
    name: "lowpoly",
    command: ["lowpoly"],
    summary: "Optimize a 3D model (GLB) into a game-ready low-poly mesh with Tripo Studio",
    description: "Runs Tripo Studio Smart Low-Poly retopology on a project .glb (or modelId) with optional quad topology and Smart UV.",
    risk: "paid",
    scope: "project",
    tool: { media: ["3d"], title: { en: "Smart Low-Poly (Tripo Studio)", "zh-CN": "智能低模优化 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source .glb model in the project" },
        modelId: { type: "string", minLength: 1, description: "Existing Tripo Studio model ID instead of a local file" },
        faces: { type: "integer", minimum: 500, maximum: 25_000, default: 4_000, description: "Target face limit (500–20,000 triangles; 500–10,000/25,000 quads)" },
        quad: { type: "boolean", default: false, description: "Use quad topology instead of triangles" },
        bake: { type: "boolean", default: true, description: "Bake high-resolution texture/normal details onto the low-poly mesh" },
        smartUv: { type: "boolean", default: false, description: "Run Smart UV unwrapping (Pro/Advanced/Max)" },
      },
    },
    async run(input, host) {
      return lowpolyModel(host, input);
    },
  },
  {
    name: "animate",
    command: ["animate"],
    summary: "Rig and animate a 3D character (GLB) with Tripo Studio credits",
    description: "Rigs a character model (reusing cached paid rigs for 6 days), retargets up to 5 preset animations, and exports a baked GLB.",
    risk: "paid",
    scope: "project",
    tool: { media: ["3d"], title: { en: "Rig & Animate (Tripo Studio)", "zh-CN": "绑骨与动画 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source .glb character model in the project" },
        modelId: { type: "string", minLength: 1, description: "Existing Tripo Studio model ID instead of a local file" },
        moves: {
          type: "array",
          items: { type: "string", minLength: 1 },
          minItems: 1,
          maxItems: 5,
          description: "Up to 5 animation preset names (e.g. idle, walk, run) or full Tripo preset IDs",
        },
        topology: { enum: RIG_TOPOLOGIES, default: "biped", description: "Skeleton anatomy topology" },
        spec: { enum: RIG_SPECS, default: "tripo", description: "Target rig specification" },
      },
    },
    async run(input, host) {
      return animateModel(host, input);
    },
  },
  {
    name: "balance",
    command: ["balance"],
    summary: "Check your Tripo Studio subscription credit balance",
    risk: "read",
    scope: "global",
    input: { type: "object", properties: {} },
    async run(_input, host) {
      return getBalance(host);
    },
  },
  {
    name: "status",
    command: ["status"],
    summary: "Check Tripo Studio sign-in status on this computer",
    risk: "read",
    scope: "global",
    agents: false,
    input: { type: "object", properties: {} },
    examples: [{ input: {}, about: "Check whether Tripo Studio is signed in" }],
    async run(_input, host) {
      const status = await getAuthStatus(host);
      return {
        text: status.signedIn ? "Signed in to Tripo Studio." : "Not signed in to Tripo Studio.",
        data: status,
      };
    },
  },
  {
    name: "tools",
    command: ["tools"],
    summary: "List live MCP tools advertised by your signed-in Tripo Studio session",
    risk: "read",
    scope: "global",
    input: {
      type: "object",
      properties: {
        refresh: { type: "boolean", default: false, description: "Bypass cached tool list and re-query the server" },
        schemas: { type: "boolean", default: false, description: "Include tool input schemas in structured output" },
      },
    },
    async run(input, host) {
      const mcp = await TripoMcpClient.connect(host);
      const map = await mcp.listTools({ refresh: Boolean(input.refresh) });
      const list = [...map.values()].map((tool) => ({
        name: tool.name,
        ...(typeof tool.description === "string" ? { description: tool.description } : {}),
        ...(input.schemas && tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
      }));
      return {
        text: `Tripo Studio MCP exposes ${list.length} tools:\n${list.map((t) => `- ${t.name}`).join("\n")}`,
        data: { count: list.length, tools: list },
      };
    },
  },
  {
    name: "login",
    command: ["login"],
    summary: "Sign in to your Tripo Studio account via OAuth 2.1",
    description:
      "Starts a local loopback OAuth 2.1 PKCE sign-in flow against Tripo Studio MCP. Open the printed link in your browser to authorize your personal Tripo Studio subscription credits.",
    risk: "write",
    scope: "global",
    input: { type: "object", properties: {} },
    async run(_input, host) {
      clearMcpCache();
      await loginFlow(host);
      const status = await getAuthStatus(host);
      return {
        text: "Signed in to Tripo Studio. You can now choose Tripo Studio models in Canvas model-3d nodes or run `omg gen 3d --model tripo-studio/v3.5-20261108`.",
        data: status,
      };
    },
  },
  {
    name: "login_complete",
    command: ["login-complete"],
    summary: "Complete an active Tripo Studio sign-in with a pasted callback URL",
    risk: "write",
    scope: "global",
    agents: false,
    positional: ["callbackUrl"],
    input: {
      type: "object",
      properties: {
        callbackUrl: { type: "string", minLength: 1, description: "Full callback URL from your browser address bar" },
      },
      required: ["callbackUrl"],
    },
    async run(input) {
      await completeLogin(input.callbackUrl);
      return { text: "Completed Tripo Studio sign-in.", data: { signedIn: true } };
    },
  },
  {
    name: "logout",
    command: ["logout"],
    summary: "Sign out of Tripo Studio and remove stored OAuth tokens",
    risk: "write",
    scope: "global",
    agents: false,
    input: { type: "object", properties: {} },
    async run(_input, host) {
      clearMcpCache();
      await logoutFlow(host);
      return { text: "Signed out of Tripo Studio.", data: { signedIn: false } };
    },
  },
];
