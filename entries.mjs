// OhMyGame plugin entries for Tripo Studio (https://msapi.tripo3d.ai/mcp):
// native Canvas `model-3d` generation (`provides: "3d"`), full image preprocessing & 3D Studio file tools,
// cloud library & task controls, 6-format export, and OAuth 2.1 login.
import { clearMcpCache, TripoMcpClient } from "./lib/mcp.mjs";
import { completeLogin, getAuthStatus, loginFlow, logoutFlow } from "./lib/oauth.mjs";
import {
  animateModel,
  cancelTask,
  completeModel,
  EXPORT_FORMATS,
  EXPORT_ORIENTATIONS,
  EXPORT_TEXTURE_SIZES,
  exportModel,
  FBX_PRESETS,
  generateModel,
  generateMultiviewImages,
  generatePbr,
  getAsset,
  getBalance,
  listAssets,
  listMotionPresets,
  listTasks,
  lowpolyModel,
  MODELS,
  remeshModel,
  retextureModel,
  RIG_SPECS,
  RIG_TOPOLOGIES,
  rigModel,
  SEGMENTATION_GRANULARITIES,
  segmentModel,
  splitImage,
  stageLocalImage,
  textToMotion,
  upscaleImage,
  upscaleTexture,
  uvUnwrap,
} from "./lib/tripo.mjs";

export default [
  // --- Core 3D generation (Canvas native `provides: "3d"` + Studio workbench) ---
  {
    name: "model",
    command: ["3d"],
    summary: "Make a 3D model (GLB) using your Tripo Studio subscription credits (HD v3.5 / Smart Mesh P2)",
    description:
      "Generates a GLB model from text, one picture, or up to four views (front, left, back, right) through Tripo Studio MCP with full official Studio controls (HD detailed geometry up to 5M faces, Texture 4.0 / Native seamless 3D textures, 2K/4K/8K, PBR, Delight, Smart Mesh P2 quads/symmetry, and part generation).",
    risk: "paid",
    scope: "project",
    provides: "3d",
    positional: ["prompt"],
    input: {
      type: "object",
      properties: {
        prompt: { type: "string", minLength: 1, maxLength: 2000, description: "What to generate when no reference image is given" },
        negativePrompt: { type: "string", maxLength: 2000, description: "Optional exclusions for HD text-to-3D" },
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
        front: { type: "string", minLength: 1, description: "Explicit front-view image path in project (multi-view mode)" },
        left: { type: "string", minLength: 1, description: "Explicit left-view image path in project (multi-view mode)" },
        back: { type: "string", minLength: 1, description: "Explicit back-view image path in project (multi-view mode)" },
        right: { type: "string", minLength: 1, description: "Explicit right-view image path in project (multi-view mode)" },
        geometryQuality: {
          enum: ["standard", "detailed"],
          default: "standard",
          description: "HD geometry detail tier (standard or detailed; supported on HD v3.1 & v3.5, up to 5M faces on v3.5)",
        },
        faces: {
          type: "integer",
          minimum: 500,
          maximum: 5_000_000,
          description: "Optional target face limit; omit to use Tripo Studio's native high-poly default",
        },
        texture: { type: "boolean", default: true, description: "Generate textures" },
        textureMode: {
          enum: ["3.5", "traditional", "native"],
          default: "3.5",
          description: "HD texture engine: 3.5 (default), traditional (Texture 4.0, 2K/4K/8K), or native (seamless 3D Texture 4.0, 2K)",
        },
        textureResolution: { enum: ["2K", "4K", "8K"], default: "2K", description: "Texture detail level (2K standard, 4K detailed, 8K extreme)" },
        pbr: { type: "boolean", default: false, description: "Generate PBR metallic/roughness/normal maps" },
        delight: { type: "boolean", default: false, description: "Remove baked lighting from textures" },
        quad: { type: "boolean", default: false, description: "Prefer quad topology (Smart Mesh P2 / HD v3.1/v3.0/v2.5)" },
        symmetry: { type: "boolean", default: false, description: "Enforce symmetry (Smart Mesh P2 only)" },
        generateParts: { type: "boolean", default: false, description: "Generate pre-segmented parts (HD only; disables textures)" },
        segmentationGranularity: { enum: SEGMENTATION_GRANULARITIES, default: "balanced", description: "Part granularity when generateParts=true" },
      },
    },
    async run(input, host) {
      return generateModel(host, input);
    },
  },

  // --- Image preprocessing tools (official Tripo Studio multi-view / split / upscale) ---
  {
    name: "multiview_images",
    command: ["multiview-images"],
    summary: "Generate front, left, back, and right turnaround views from one picture",
    description: "Calls Tripo Studio `tripo_generate_multiview_images` to turn one character/object picture into 4 consistent views ready for Multi-View 3D generation.",
    risk: "paid",
    scope: "project",
    tool: { media: ["image"], title: { en: "Generate 4 Views (Tripo Studio)", "zh-CN": "单图生成四视图 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source image in the project (PNG/JPEG/WebP)" },
      },
      required: ["file"],
    },
    async run(input, host) {
      return generateMultiviewImages(host, input);
    },
  },
  {
    name: "split_image",
    command: ["split-image"],
    summary: "Split a composite sheet or multi-subject image into separate images",
    description: "Calls Tripo Studio `tripo_split_image` to separate multiple subjects or sheets into individual project images.",
    risk: "paid",
    scope: "project",
    tool: { media: ["image"], title: { en: "Split Image (Tripo Studio)", "zh-CN": "智能拆图 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source image in the project (PNG/JPEG/WebP)" },
      },
      required: ["file"],
    },
    async run(input, host) {
      return splitImage(host, input);
    },
  },
  {
    name: "upscale_image",
    command: ["upscale-image"],
    summary: "Upscale a reference image for sharper 3D generation",
    description: "Calls Tripo Studio `tripo_upscale_image` and saves the upscaled image into the project.",
    risk: "paid",
    scope: "project",
    tool: { media: ["image"], title: { en: "Upscale Image (Tripo Studio)", "zh-CN": "图片超分 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source image in the project (PNG/JPEG/WebP)" },
      },
      required: ["file"],
    },
    async run(input, host) {
      return upscaleImage(host, input);
    },
  },

  // --- Texture, Material & UV tools ---
  {
    name: "retexture",
    command: ["retexture"],
    summary: "Retexture a 3D model from text, single image, or multi-view images (Texture 4.0 / PBR / Delight)",
    description: "Uploads a project .glb (or references a Tripo Studio modelId) and generates new textures with full Texture 4.0, Native seamless 3D texture, style reference, part targeting, Delight, and optional PBR.",
    risk: "paid",
    scope: "project",
    tool: { media: ["3d"], title: { en: "Retexture (Tripo Studio)", "zh-CN": "重绘贴图 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source .glb model in the project" },
        modelId: { type: "string", minLength: 1, description: "Existing Tripo Studio model ID instead of a local file" },
        prompt: { type: "string", minLength: 1, maxLength: 4000, description: "Text prompt describing the new texture" },
        image: { type: "string", minLength: 1, description: "Single reference picture in the project (PNG/JPEG/WebP)" },
        front: { type: "string", minLength: 1, description: "Multi-view front reference image" },
        left: { type: "string", minLength: 1, description: "Multi-view left reference image" },
        back: { type: "string", minLength: 1, description: "Multi-view back reference image" },
        right: { type: "string", minLength: 1, description: "Multi-view right reference image" },
        styleImage: { type: "string", minLength: 1, description: "Optional style reference image in the project" },
        partNames: { type: "array", items: { type: "string", minLength: 1 }, description: "Optional part_names to restrict texturing" },
        textureMode: { enum: ["3.5", "traditional", "native"], default: "3.5", description: "Texture engine (3.5, traditional 4.0, or native seamless)" },
        textureResolution: { enum: ["2K", "4K", "8K"], default: "2K", description: "Output texture detail level" },
        textureAlignment: { enum: ["original_image", "geometry"], description: "Alignment preference" },
        delight: { type: "boolean", default: false, description: "Remove baked lighting from generated textures" },
        pbr: { type: "boolean", default: false, description: "Chain PBR material map generation" },
        textureSeed: { type: "integer", description: "Optional deterministic texture seed" },
      },
    },
    async run(input, host) {
      return retextureModel(host, input);
    },
  },
  {
    name: "upscale_texture",
    command: ["upscale-texture"],
    summary: "Upscale a 3D model's textures to 4K or 8K",
    description: "Calls Tripo Studio `tripo_texture_upscale` to upgrade texture detail to 4K (detailed) or 8K (extreme).",
    risk: "paid",
    scope: "project",
    tool: { media: ["3d"], title: { en: "Upscale Texture 4K/8K (Tripo Studio)", "zh-CN": "贴图超分 4K/8K (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source .glb model in the project" },
        modelId: { type: "string", minLength: 1, description: "Existing Tripo Studio model ID" },
        textureResolution: { enum: ["4K", "8K"], default: "4K", description: "Target upscaled resolution (4K or 8K)" },
      },
    },
    async run(input, host) {
      return upscaleTexture(host, input);
    },
  },
  {
    name: "pbr",
    command: ["pbr"],
    summary: "Generate PBR metallic/roughness/normal maps for a 3D model",
    description: "Calls Tripo Studio `tripo_generate_pbr` on a textured .glb or Studio modelId.",
    risk: "paid",
    scope: "project",
    tool: { media: ["3d"], title: { en: "Generate PBR (Tripo Studio)", "zh-CN": "生成 PBR 材质 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source .glb model in the project" },
        modelId: { type: "string", minLength: 1, description: "Existing Tripo Studio model ID" },
      },
    },
    async run(input, host) {
      return generatePbr(host, input);
    },
  },
  {
    name: "uv",
    command: ["uv"],
    summary: "Unwrap UVs on a 3D model",
    description: "Calls Tripo Studio `tripo_uv_unwrap` and saves the unwrapped GLB into the project.",
    risk: "paid",
    scope: "project",
    tool: { media: ["3d"], title: { en: "UV Unwrap (Tripo Studio)", "zh-CN": "UV 展平 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source .glb model in the project" },
        modelId: { type: "string", minLength: 1, description: "Existing Tripo Studio model ID" },
      },
    },
    async run(input, host) {
      return uvUnwrap(host, input);
    },
  },

  // --- Topology, Low-Poly & Parts tools ---
  {
    name: "lowpoly",
    command: ["lowpoly"],
    summary: "Optimize a 3D model into a game-ready low-poly mesh (Smart Low-Poly P1.0 / P2.0)",
    description: "Runs Tripo Studio Smart Low-Poly retopology with optional quad topology (up to 25k quads on P2.0), texture/normal baking, Smart UV, and part targeting.",
    risk: "paid",
    scope: "project",
    tool: { media: ["3d"], title: { en: "Smart Low-Poly (Tripo Studio)", "zh-CN": "智能低模优化 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source .glb model in the project" },
        modelId: { type: "string", minLength: 1, description: "Existing Tripo Studio model ID" },
        model: { enum: ["P1.0", "P2.0"], default: "P1.0", description: "Smart Low-Poly model version (P1.0 quad max 10k, P2.0 quad max 25k)" },
        faces: { type: "integer", minimum: 500, maximum: 25_000, default: 4_000, description: "Target face limit" },
        quad: { type: "boolean", default: false, description: "Use quad topology instead of triangles" },
        bake: { type: "boolean", default: true, description: "Bake high-resolution texture/normal details onto the low-poly mesh" },
        smartUv: { type: "boolean", default: false, description: "Run Smart UV unwrapping (Pro/Advanced/Max)" },
        partNames: { type: "array", items: { type: "string", minLength: 1 }, description: "Optional part_names to optimize selectively" },
      },
    },
    async run(input, host) {
      return lowpolyModel(host, input);
    },
  },
  {
    name: "remesh",
    command: ["remesh"],
    summary: "Remesh an untextured 3D model (500–50,000 faces, triangle or quad)",
    description: "Calls Tripo Studio `tripo_remesh_model` on an untextured whole model.",
    risk: "paid",
    scope: "project",
    tool: { media: ["3d"], title: { en: "Remesh (Tripo Studio)", "zh-CN": "重拓扑 Remesh (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source .glb model in the project" },
        modelId: { type: "string", minLength: 1, description: "Existing Tripo Studio model ID" },
        faces: { type: "integer", minimum: 500, maximum: 50_000, default: 10_000, description: "Target face limit (500–50,000)" },
        quad: { type: "boolean", default: false, description: "Use quad topology" },
      },
    },
    async run(input, host) {
      return remeshModel(host, input);
    },
  },
  {
    name: "segment",
    command: ["segment"],
    summary: "Segment a 3D model into named editable parts",
    description: "Calls Tripo Studio `tripo_segment_model` and returns the segmented GLB along with authoritative `partNames`.",
    risk: "paid",
    scope: "project",
    tool: { media: ["3d"], title: { en: "Segment Parts (Tripo Studio)", "zh-CN": "部件拆分 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source .glb model in the project" },
        modelId: { type: "string", minLength: 1, description: "Existing Tripo Studio model ID" },
        granularity: { enum: SEGMENTATION_GRANULARITIES, default: "balanced", description: "Segmentation granularity" },
      },
    },
    async run(input, host) {
      return segmentModel(host, input);
    },
  },
  {
    name: "complete",
    command: ["complete"],
    summary: "Fill missing internal geometry on segmented model parts",
    description: "Calls Tripo Studio `tripo_complete_model` on a segmented model (optionally scoped to selected `partNames`).",
    risk: "paid",
    scope: "project",
    tool: { media: ["3d"], title: { en: "Complete Parts (Tripo Studio)", "zh-CN": "部件补全 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source segmented .glb model in the project" },
        modelId: { type: "string", minLength: 1, description: "Existing segmented Tripo Studio model ID" },
        partNames: { type: "array", items: { type: "string", minLength: 1 }, description: "Optional subset of part_names to complete" },
      },
    },
    async run(input, host) {
      return completeModel(host, input);
    },
  },

  // --- Rigging, Preset Animation & Text-to-Motion ---
  {
    name: "rig",
    command: ["rig"],
    summary: "Auto-rig a 3D character without animations (8 topologies, 6 engine specs)",
    description: "Calls Tripo Studio `tripo_rig_model` (reusing cached paid rigs for 6 days) and exports the rigged GLB.",
    risk: "paid",
    scope: "project",
    tool: { media: ["3d"], title: { en: "Auto-Rig (Tripo Studio)", "zh-CN": "自动绑骨 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source .glb character model in the project" },
        modelId: { type: "string", minLength: 1, description: "Existing Tripo Studio model ID" },
        topology: { enum: RIG_TOPOLOGIES, default: "biped", description: "Skeleton anatomy topology" },
        spec: { enum: RIG_SPECS, default: "tripo", description: "Target rig specification" },
      },
    },
    async run(input, host) {
      return rigModel(host, input);
    },
  },
  {
    name: "animate",
    command: ["animate"],
    summary: "Rig and animate a 3D character with Tripo Studio motion presets",
    description: "Rigs a character model (reusing cached paid rigs for 6 days), retargets up to 5 preset animations, and exports a baked GLB.",
    risk: "paid",
    scope: "project",
    tool: { media: ["3d"], title: { en: "Rig & Animate (Tripo Studio)", "zh-CN": "绑骨与预设动画 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source .glb character model in the project" },
        modelId: { type: "string", minLength: 1, description: "Existing Tripo Studio model ID" },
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
    name: "motion",
    command: ["motion"],
    summary: "Generate a custom animation from text prompts and apply it to a 3D character",
    description: "Calls Tripo Studio `tripo_text_to_motion` (1–5 ordered segments, 1–10s each) and optionally rigs & retargets the custom motion onto a character GLB.",
    risk: "paid",
    scope: "project",
    tool: { media: ["3d"], title: { en: "Text-to-Motion (Tripo Studio)", "zh-CN": "文字生成动画 (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Target .glb character model in the project" },
        modelId: { type: "string", minLength: 1, description: "Target Tripo Studio model ID" },
        prompt: { type: "string", minLength: 1, maxLength: 1000, description: "Single-segment motion description" },
        durationSeconds: { type: "number", minimum: 1, maximum: 10, default: 4, description: "Duration for single-segment prompt (1–10s)" },
        segments: {
          type: "array",
          minItems: 1,
          maxItems: 5,
          items: {
            type: "object",
            properties: {
              prompt: { type: "string", minLength: 1, maxLength: 1000 },
              durationSeconds: { type: "number", minimum: 1, maximum: 10, default: 3 },
            },
            required: ["prompt"],
          },
          description: "1–5 ordered motion segments with prompts and durations",
        },
        topology: { enum: RIG_TOPOLOGIES, default: "biped", description: "Skeleton topology if rigging is needed" },
        spec: { enum: RIG_SPECS, default: "tripo", description: "Target rig spec" },
      },
    },
    async run(input, host) {
      return textToMotion(host, input);
    },
  },

  // --- Multi-format Export ---
  {
    name: "export",
    command: ["export"],
    summary: "Export a Tripo Studio model in GLB, FBX, OBJ, USDZ, STL, or 3MF format",
    description: "Calls Tripo Studio `tripo_export_model` with full format, FBX preset (blender/3dsmax/mixamo), texture size (512–8K), orientation, UV packing, and animation baking options.",
    risk: "write",
    scope: "project",
    tool: { media: ["3d"], title: { en: "Export FBX/OBJ/USDZ/STL (Tripo Studio)", "zh-CN": "多格式导出 FBX/OBJ/USDZ (Tripo Studio)" } },
    positional: ["file"],
    input: {
      type: "object",
      properties: {
        file: { type: "string", minLength: 1, description: "Source .glb model in the project" },
        modelId: { type: "string", minLength: 1, description: "Existing Tripo Studio model ID (e.g. from cloud library)" },
        format: { enum: EXPORT_FORMATS, default: "glb", description: "Target format" },
        name: { type: "string", minLength: 1, maxLength: 200, description: "Optional output filename stem" },
        fbxPreset: { enum: FBX_PRESETS, description: "Target FBX preset (format=fbx only)" },
        texturePackaging: { enum: ["zip", "embedded"], description: "Texture packaging for FBX/OBJ" },
        exportVertexColors: { type: "boolean", description: "Include vertex colors (format=obj only)" },
        textureSize: { enum: EXPORT_TEXTURE_SIZES, description: "Exported texture resolution (512–8192)" },
        packUv: { type: "boolean", description: "Repack UVs during export" },
        orientation: { enum: EXPORT_ORIENTATIONS, description: "Forward/up orientation override" },
        animations: { type: "array", items: { type: "string", minLength: 1 }, description: "Retarget task IDs to bake into GLB/FBX/USDZ" },
      },
    },
    async run(input, host) {
      return exportModel(host, input);
    },
  },

  // --- Cloud Studio Library, Presets, Tasks & Workbench Helper ---
  {
    name: "assets",
    command: ["assets"],
    summary: "List your personal Tripo Studio cloud 3D model library",
    risk: "read",
    scope: "global",
    input: {
      type: "object",
      properties: {
        pageSize: { type: "integer", minimum: 1, maximum: 50, default: 20 },
        pageToken: { type: "string", minLength: 1 },
      },
    },
    async run(input, host) {
      return listAssets(host, input);
    },
  },
  {
    name: "asset",
    command: ["asset"],
    summary: "Inspect one Tripo Studio cloud model (preview, part_names, animations)",
    risk: "read",
    scope: "global",
    positional: ["modelId"],
    input: {
      type: "object",
      properties: {
        modelId: { type: "string", minLength: 1, description: "Tripo Studio model UUID" },
      },
      required: ["modelId"],
    },
    async run(input, host) {
      return getAsset(host, input);
    },
  },
  {
    name: "presets",
    command: ["presets"],
    summary: "List live Tripo Studio animation presets for a skeleton topology",
    risk: "read",
    scope: "global",
    input: {
      type: "object",
      properties: {
        topology: { enum: RIG_TOPOLOGIES, default: "biped" },
        pageToken: { type: "string", minLength: 1 },
      },
    },
    async run(input, host) {
      return listMotionPresets(host, input);
    },
  },
  {
    name: "tasks",
    command: ["tasks"],
    summary: "List active or recent Tripo Studio cloud tasks",
    risk: "read",
    scope: "global",
    input: {
      type: "object",
      properties: {
        activeOnly: { type: "boolean", default: true },
        pageSize: { type: "integer", minimum: 1, maximum: 50, default: 20 },
        pageToken: { type: "string", minLength: 1 },
      },
    },
    async run(input, host) {
      return listTasks(host, input);
    },
  },
  {
    name: "cancel",
    command: ["cancel"],
    summary: "Cancel a running Tripo Studio task",
    risk: "write",
    scope: "global",
    positional: ["taskId"],
    input: {
      type: "object",
      properties: {
        taskId: { type: "string", minLength: 1, description: "Tripo Studio task UUID" },
      },
      required: ["taskId"],
    },
    async run(input, host) {
      return cancelTask(host, input);
    },
  },
  {
    name: "stage_image",
    command: ["stage-image"],
    summary: "Save a base64 image dropped into the Tripo Studio panel into the project",
    risk: "write",
    scope: "project",
    agents: false,
    input: {
      type: "object",
      properties: {
        name: { type: "string", minLength: 1, maxLength: 120 },
        base64: { type: "string", minLength: 1 },
      },
      required: ["base64"],
    },
    async run(input, host) {
      return stageLocalImage(host, input);
    },
  },

  // --- Account & Session ---
  {
    name: "balance",
    command: ["balance"],
    summary: "Check your Tripo Studio session overview (tools, active tasks, Studio library, balance)",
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
        text: "Signed in to Tripo Studio. Open the Tripo Studio panel in your workspace or choose Tripo Studio models in Canvas model-3d nodes.",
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
