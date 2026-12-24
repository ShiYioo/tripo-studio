// Official-parity Tripo Studio workbench controller inside OhMyGame.
const isZh = (document.documentElement.lang || "").toLowerCase().startsWith("zh");

const STR = isZh
  ? {
      connected: "已连接",
      disconnected: "未登录",
      waiting: "等待授权",
      signIn: "登录 Tripo Studio",
      signOut: "退出登录",
      authTitle: "连接你的 Tripo Studio 账号",
      authDesc: "通过 OAuth 2.1 授权后，即可直接消耗个人 Tripo Studio 订阅积分（HD v3.5 / Smart Mesh P2 / 四视图 / 贴图 4.0 / 部件 / 绑骨与文生动作）。",
      authPending: "复制下方短链接在浏览器打开确认授权，完成后会自动连接：",
      copyLink: "复制链接",
      copied: "已复制登录链接",
      completeAuth: "完成授权",
      tabs: { generate: "生成 3D", edit: "精修/导出", rig: "绑骨/动画", library: "我的云端" },
      modes: { text: "文生 3D", image: "单图生 3D", multiview: "多视图 3D" },
      promptLabel: "描述你想生成的 3D 模型",
      negLabel: "负向提示词（HD 专属）",
      singleTag: "参考图",
      dropHint: "点击或拖入图片",
      pickProjectImg: "— 或从当前项目图片选取 —",
      make4View: "单图生成四视图",
      splitSheet: "智能拆图",
      upscaleImg: "图片超分",
      mvHint: "官方多视图模式：分别放入正面（必填）及左/背/右视图。如果你手里是一张拼合三视图，可先点下方「智能拆图」再一键分配槽位。",
      slots: { front: "正面 *", left: "左侧", back: "背面", right: "右侧" },
      mvFromFront: "用正面图自动生成四视图",
      mvSplitSheet: "上传拼图并智能拆图",
      splitTray: "拆图结果 — 点击分配到视角槽位",
      paramsTitle: "模型版本与官网高精参数",
      modelLabel: "模型版本",
      geoLabel: "几何精度",
      facesLabel: "面数上限",
      facesAuto: "留空=官网原精度",
      quadLabel: "四边面拓扑（Quad）",
      symmetryLabel: "对称约束（Smart Mesh P2）",
      partsLabel: "分部件生成（HD，不含贴图）",
      partsGranLabel: "分部件粒度",
      textureLabel: "生成贴图",
      texModeLabel: "贴图引擎",
      texResLabel: "贴图清晰度",
      pbrLabel: "PBR 材质贴图",
      delightLabel: "去光照 Delight",
      generateBtn: "开始生成 3D 模型",
      targetTitle: "目标 3D 模型",
      inspectParts: "读取部件",
      targetFileLabel: "当前项目 .glb 文件",
      targetIdLabel: "或 Tripo Studio 云端模型 ID（免重复上传）",
      pickProjectGlb: "— 选择项目里的 .glb 模型 —",
      detectedParts: "已识别部件（点击勾选仅处理选中部件）",
      retexTitle: "重绘贴图（Texture 4.0 / PBR / Delight）",
      retexPrompt: "贴图描述词（或选下方参考图）",
      retexImg: "单图参考",
      retexStyle: "风格参考图（可选）",
      retexPbr: "同时生成 PBR",
      retexDelight: "去光照 Delight",
      retexBtn: "重绘贴图",
      tex4k: "贴图超分 4K",
      tex8k: "贴图超分 8K",
      pbrOnly: "生成 PBR",
      uvOnly: "UV 展平",
      retopoTitle: "智能低模 Smart Low-Poly & 重拓扑 Remesh",
      lpVer: "Smart Low-Poly 版本",
      lpFaces: "目标面数",
      lpQuad: "四边面",
      lpBake: "烘焙高模法线/贴图",
      lpUv: "Smart UV",
      lpBtn: "智能低模优化",
      remeshBtn: "重拓扑 Remesh",
      segTitle: "部件拆分与补全",
      segBtn: "部件拆分",
      compBtn: "补全缺失几何",
      expTitle: "多格式导出",
      expFmt: "导出格式",
      expTex: "贴图尺寸",
      expFbx: "FBX 预设",
      expOrient: "朝向",
      expUv: "重排 UV",
      expBtn: "导出并保存到项目",
      rigTitle: "自动绑骨",
      rigTopo: "骨骼拓扑",
      rigSpec: "骨骼规范",
      rigSourceHint: (s) => (s ? `当前目标模型：${s}` : "请先在「精修/导出」或「我的云端」选中一个模型"),
      rigOnly: "仅自动绑骨并导出 GLB",
      presetsTitle: "官网动作库（最多选 5 个）",
      loadPresets: "刷新动作库",
      applyPresets: "应用选中动作并导出动画 GLB",
      t2mTitle: "文字生成自定义动画（Text-to-Motion）",
      addSeg: "+ 添加分段",
      runMotion: "生成自定义动画并应用到模型",
      cloudTitle: "我的 Tripo Studio 云端模型",
      cloudDesc: "直接浏览你账号在 studio.tripo3d.ai 生成的全部 3D 资产，一键拉取到本地项目或直接继续精修/绑骨。",
      loadAssets: "刷新云端",
      tasksTitle: "进行中任务",
      loadTasks: "刷新任务",
      accountTitle: "账号与会话",
      addCanvas: "添加到画布",
      sendEdit: "去精修",
      sendRig: "去绑骨",
      pullGlb: "下载 GLB",
      cancelTask: "取消",
      addedCanvas: "已添加到当前画布！",
      noAssets: "云端暂无模型（或尚未刷新）",
      noTasks: "当前没有进行中的任务",
      noPresets: "点击右上角「刷新动作库」拉取官网全部动作预设",
      needLogin: "请先登录 Tripo Studio 账号。",
      needModel: "请先选择一个项目 .glb 文件或填入 Tripo Studio 云端 Model ID。",
    }
  : {
      connected: "Connected",
      disconnected: "Signed out",
      waiting: "Awaiting login",
      signIn: "Sign in",
      signOut: "Sign out",
      authTitle: "Connect your Tripo Studio account",
      authDesc: "Sign in via OAuth 2.1 to spend your personal Tripo Studio subscription credits across HD v3.5, Smart Mesh P2, 4-view turnaround, Texture 4.0, parts, rigging, and text-to-motion.",
      authPending: "Copy this short link and open it in your browser to approve:",
      copyLink: "Copy link",
      copied: "Sign-in link copied",
      completeAuth: "Complete",
      tabs: { generate: "Generate", edit: "Edit & Export", rig: "Rig & Motion", library: "My Studio" },
      modes: { text: "Text to 3D", image: "Image to 3D", multiview: "Multi-View 3D" },
      promptLabel: "Prompt",
      negLabel: "Negative prompt (HD)",
      singleTag: "Reference Image",
      dropHint: "Click or drop image",
      pickProjectImg: "— or pick from project images —",
      make4View: "Generate 4 Views",
      splitSheet: "Split Image",
      upscaleImg: "Upscale Image",
      mvHint: "Official Multi-View mode: place Front (required) plus Left/Back/Right views. Have a combined 3-view sheet? Click Split Image below and assign each crop to a slot.",
      slots: { front: "Front *", left: "Left", back: "Back", right: "Right" },
      mvFromFront: "Auto-generate 4 views from Front",
      mvSplitSheet: "Upload sheet & Split Image",
      splitTray: "Split Results — Assign to View Slot",
      paramsTitle: "Model & Official Quality Controls",
      modelLabel: "Model Version",
      geoLabel: "Geometry Quality",
      facesLabel: "Face Limit",
      facesAuto: "Blank = native HD",
      quadLabel: "Quad Topology",
      symmetryLabel: "Symmetry (Smart Mesh P2)",
      partsLabel: "Generate Parts (HD, untextured)",
      partsGranLabel: "Part Granularity",
      textureLabel: "Generate Textures",
      texModeLabel: "Texture Engine",
      texResLabel: "Texture Quality",
      pbrLabel: "PBR Materials",
      delightLabel: "Delight (Remove Shadows)",
      generateBtn: "Generate 3D Model",
      targetTitle: "Target 3D Model",
      inspectParts: "Load Parts",
      targetFileLabel: "Project .glb File",
      targetIdLabel: "Or Tripo Studio Cloud Model ID (no re-upload)",
      pickProjectGlb: "— pick a project .glb model —",
      detectedParts: "Detected Parts (click to toggle)",
      retexTitle: "Retexture (Texture 4.0 / PBR / Delight)",
      retexPrompt: "Texture Prompt (or choose Reference Image below)",
      retexImg: "Reference Image",
      retexStyle: "Style Image (optional)",
      retexPbr: "Chain PBR",
      retexDelight: "Delight",
      retexBtn: "Retexture",
      tex4k: "Upscale 4K",
      tex8k: "Upscale 8K",
      pbrOnly: "Generate PBR",
      uvOnly: "UV Unwrap",
      retopoTitle: "Smart Low-Poly & Remesh",
      lpVer: "Smart Low-Poly Version",
      lpFaces: "Target Faces",
      lpQuad: "Quad",
      lpBake: "Bake High-Res Details",
      lpUv: "Smart UV",
      lpBtn: "Smart Low-Poly",
      remeshBtn: "Remesh",
      segTitle: "Parts: Segment & Complete",
      segBtn: "Segment Parts",
      compBtn: "Complete Parts",
      expTitle: "Multi-Format Export",
      expFmt: "Format",
      expTex: "Texture Size",
      expFbx: "FBX Preset",
      expOrient: "Orientation",
      expUv: "Pack UV",
      expBtn: "Export & Save",
      rigTitle: "Auto-Rig",
      rigTopo: "Skeleton Topology",
      rigSpec: "Rig Spec",
      rigSourceHint: (s) => (s ? `Active target: ${s}` : "Select a target model in Edit & Export or My Studio first."),
      rigOnly: "Auto-Rig Only (GLB)",
      presetsTitle: "Official Motion Presets (max 5)",
      loadPresets: "Load Presets",
      applyPresets: "Apply Presets & Export Animated GLB",
      t2mTitle: "Text-to-Motion (Custom Animation)",
      addSeg: "+ Segment",
      runMotion: "Generate Custom Motion & Apply",
      cloudTitle: "My Tripo Studio Cloud Models",
      cloudDesc: "Browse models from your studio.tripo3d.ai library, pull them into this project, or continue editing/rigging without re-uploading.",
      loadAssets: "Refresh Library",
      tasksTitle: "Active Tasks",
      loadTasks: "Refresh Tasks",
      accountTitle: "Account & Session",
      addCanvas: "Add to Canvas",
      sendEdit: "Edit",
      sendRig: "Rig/Animate",
      pullGlb: "Pull GLB",
      cancelTask: "Cancel",
      addedCanvas: "Added to Canvas!",
      noAssets: "No cloud models loaded yet.",
      noTasks: "No active tasks.",
      noPresets: "Click Load Presets to browse official Tripo Studio animations.",
      needLogin: "Sign in to Tripo Studio first.",
      needModel: "Select a project .glb file or provide a Tripo Studio model ID.",
    };

const MODEL_META = {
  "v3.5-20261108": { family: "hd", quad: false, geo: true, sym: false, range: "500–2M (5M detailed)" },
  "Nexus-v2.0-20260801": { family: "smart_mesh", quad: true, defaultQuad: true, geo: false, sym: true, range: "500–25k quad / 50k tri" },
  "v3.1-20260211": { family: "hd", quad: true, geo: true, sym: false, range: "500–1M (2M detailed / 50k quad)" },
  "Nexus-v1.0-20260214": { family: "smart_mesh", quad: false, geo: false, sym: false, range: "500–20k" },
  "v3.0-20250812": { family: "hd", quad: true, geo: false, sym: false, range: "20k–1M (50k quad)" },
  "v2.5-20250123": { family: "hd", quad: true, geo: false, sym: false, range: "20k–1M (50k quad)" },
};

const $ = (id) => document.getElementById(id);

const state = {
  signedIn: false,
  tab: "generate",
  genMode: "image",
  slots: { single: null, front: null, left: null, back: null, right: null },
  previews: {}, // path -> dataUrl
  splitItems: [],
  projectImages: [],
  projectModels: [],
  detectedParts: [],
  selectedParts: new Set(),
  presets: [],
  selectedPresets: new Set(),
  motionSegments: [{ prompt: "Wave happily and then do a quick spin", durationSeconds: 4 }],
  lastResult: null, // { path?, modelId? }
  pendingFileSlot: null,
  splitAfterUpload: false,
};

function applyLabels() {
  $("tab-generate").textContent = STR.tabs.generate;
  $("tab-edit").textContent = STR.tabs.edit;
  $("tab-rig").textContent = STR.tabs.rig;
  $("tab-library").textContent = STR.tabs.library;
  $("btn-auth-login").textContent = STR.signIn;
  $("t-auth-title").textContent = STR.authTitle;
  $("t-auth-desc").textContent = STR.authDesc;
  $("btn-auth-start").textContent = STR.signIn;
  $("t-auth-pending").textContent = STR.authPending;
  $("btn-auth-copy").textContent = STR.copyLink;
  $("btn-auth-complete").textContent = STR.completeAuth;
  $("btn-auth-logout").textContent = STR.signOut;

  $("mode-text").textContent = STR.modes.text;
  $("mode-image").textContent = STR.modes.image;
  $("mode-multiview").textContent = STR.modes.multiview;
  $("t-prompt-label").textContent = STR.promptLabel;
  $("t-neg-label").textContent = STR.negLabel;
  $("t-single-tag").textContent = STR.singleTag;
  for (const key of ["single", "front", "left", "back", "right"]) {
    $(`empty-${key}`).textContent = STR.dropHint;
  }
  $("t-slot-front").textContent = STR.slots.front;
  $("t-slot-left").textContent = STR.slots.left;
  $("t-slot-back").textContent = STR.slots.back;
  $("t-slot-right").textContent = STR.slots.right;
  $("t-mv-hint").textContent = STR.mvHint;
  $("btn-make-4view").textContent = STR.make4View;
  $("btn-split-sheet").textContent = STR.splitSheet;
  $("btn-upscale-img").textContent = STR.upscaleImg;
  $("btn-mv-from-front").textContent = STR.mvFromFront;
  $("btn-mv-split-sheet").textContent = STR.mvSplitSheet;
  $("t-split-tray").textContent = STR.splitTray;

  $("t-params-title").textContent = STR.paramsTitle;
  $("t-model-label").textContent = STR.modelLabel;
  $("t-geo-label").textContent = STR.geoLabel;
  $("t-faces-label").textContent = STR.facesLabel;
  $("gen-faces").placeholder = STR.facesAuto;
  $("t-quad-label").textContent = STR.quadLabel;
  $("t-symmetry-label").textContent = STR.symmetryLabel;
  $("t-parts-label").textContent = STR.partsLabel;
  $("t-parts-gran-label").textContent = STR.partsGranLabel;
  $("t-texture-label").textContent = STR.textureLabel;
  $("t-tex-mode-label").textContent = STR.texModeLabel;
  $("t-tex-res-label").textContent = STR.texResLabel;
  $("t-pbr-label").textContent = STR.pbrLabel;
  $("t-delight-label").textContent = STR.delightLabel;
  $("btn-generate").textContent = STR.generateBtn;

  $("t-target-title").textContent = STR.targetTitle;
  $("btn-inspect-parts").textContent = STR.inspectParts;
  $("t-target-file-label").textContent = STR.targetFileLabel;
  $("t-target-id-label").textContent = STR.targetIdLabel;
  $("t-detected-parts").textContent = STR.detectedParts;
  $("t-retex-title").textContent = STR.retexTitle;
  $("t-retex-prompt-label").textContent = STR.retexPrompt;
  $("t-retex-img-label").textContent = STR.retexImg;
  $("t-retex-style-label").textContent = STR.retexStyle;
  $("t-retex-pbr").textContent = STR.retexPbr;
  $("t-retex-delight").textContent = STR.retexDelight;
  $("btn-retexture").textContent = STR.retexBtn;
  $("btn-tex-4k").textContent = STR.tex4k;
  $("btn-tex-8k").textContent = STR.tex8k;
  $("btn-pbr-only").textContent = STR.pbrOnly;
  $("btn-uv-only").textContent = STR.uvOnly;
  $("t-retopo-title").textContent = STR.retopoTitle;
  $("t-lp-ver-label").textContent = STR.lpVer;
  $("t-lp-faces-label").textContent = STR.lpFaces;
  $("t-lp-quad").textContent = STR.lpQuad;
  $("t-lp-bake").textContent = STR.lpBake;
  $("t-lp-uv").textContent = STR.lpUv;
  $("btn-lowpoly").textContent = STR.lpBtn;
  $("btn-remesh").textContent = STR.remeshBtn;
  $("t-seg-title").textContent = STR.segTitle;
  $("btn-segment").textContent = STR.segBtn;
  $("btn-complete").textContent = STR.compBtn;
  $("t-exp-title").textContent = STR.expTitle;
  $("t-exp-fmt-label").textContent = STR.expFmt;
  $("t-exp-tex-label").textContent = STR.expTex;
  $("t-exp-fbx-label").textContent = STR.expFbx;
  $("t-exp-orient-label").textContent = STR.expOrient;
  $("t-exp-uv").textContent = STR.expUv;
  $("btn-export").textContent = STR.expBtn;

  $("t-rig-title").textContent = STR.rigTitle;
  $("t-rig-topo-label").textContent = STR.rigTopo;
  $("t-rig-spec-label").textContent = STR.rigSpec;
  $("btn-rig-only").textContent = STR.rigOnly;
  $("t-presets-title").textContent = STR.presetsTitle;
  $("btn-load-presets").textContent = STR.loadPresets;
  $("btn-apply-presets").textContent = STR.applyPresets;
  $("t-t2m-title").textContent = STR.t2mTitle;
  $("btn-add-segment").textContent = STR.addSeg;
  $("btn-run-motion").textContent = STR.runMotion;

  $("t-cloud-title").textContent = STR.cloudTitle;
  $("t-cloud-desc").textContent = STR.cloudDesc;
  $("btn-load-assets").textContent = STR.loadAssets;
  $("t-tasks-title").textContent = STR.tasksTitle;
  $("btn-load-tasks").textContent = STR.loadTasks;
  $("t-account-title").textContent = STR.accountTitle;

  $("btn-add-canvas").textContent = STR.addCanvas;
  $("btn-send-edit").textContent = STR.sendEdit;
  $("btn-send-rig").textContent = STR.sendRig;
}

function showNotice(text, tone = "info") {
  const el = $("studio-notice");
  if (!text) {
    el.hidden = true;
    return;
  }
  el.setAttribute("tone", tone);
  el.textContent = text;
  el.hidden = false;
}

function setProgress(text, fraction) {
  const box = $("progress-box");
  if (!text) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  $("progress-text").textContent = text;
  const pct = typeof fraction === "number" && Number.isFinite(fraction) ? Math.round(Math.min(1, Math.max(0, fraction)) * 100) : 25;
  $("progress-fill").style.width = `${pct}%`;
}

function showResult(result) {
  state.lastResult = result;
  const bar = $("result-bar");
  if (!result) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  $("result-label").textContent = result.path || result.modelId || "Done";
  $("btn-add-canvas").hidden = !result.path;
}

function switchTab(tab) {
  state.tab = tab;
  for (const btn of document.querySelectorAll(".tab-btn")) {
    btn.setAttribute("aria-selected", String(btn.dataset.tab === tab));
  }
  for (const name of ["generate", "edit", "rig", "library"]) {
    $(`panel-${name}`).hidden = name !== tab;
  }
  if (tab === "rig") updateRigHint();
  if (tab === "library" && state.signedIn) {
    void loadCloudAssets();
    void loadCloudTasks();
  }
}

function setGenMode(mode) {
  state.genMode = mode;
  for (const btn of document.querySelectorAll("#gen-mode-seg button")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.mode === mode));
  }
  $("gen-text-box").hidden = mode !== "text";
  $("gen-image-box").hidden = mode !== "image";
  $("gen-multiview-box").hidden = mode !== "multiview";
}

function syncModelControls() {
  const id = $("gen-model").value;
  const meta = MODEL_META[id] ?? MODEL_META["v3.5-20261108"];
  const isHd = meta.family === "hd";
  $("gen-neg-wrap").hidden = !isHd;
  $("wrap-quad").hidden = !meta.quad;
  if (!meta.quad) $("gen-quad").checked = false;
  else if (meta.defaultQuad && !$("gen-quad").dataset.touched) $("gen-quad").checked = true;

  const quad = $("gen-quad").checked;
  $("wrap-geo-quality").hidden = !(meta.geo && !quad);
  $("wrap-symmetry").hidden = !meta.sym;
  $("wrap-parts").hidden = !isHd;
  if (!isHd) $("gen-parts").checked = false;

  const parts = $("gen-parts").checked;
  $("wrap-parts-gran").hidden = !parts;
  $("wrap-texture-toggle").hidden = parts;
  const texOn = !parts && $("gen-texture").checked;
  $("wrap-texture-opts").hidden = !texOn;
  $("wrap-tex-mode").hidden = !isHd;
  if (!isHd) $("gen-tex-mode").value = "3.5";

  const isNative = $("gen-tex-mode").value === "native";
  $("gen-tex-res").disabled = isNative;
  if (isNative) $("gen-tex-res").value = "2K";

  $("t-faces-hint").textContent = meta.range;
}

function updateSlotUi(slotKey) {
  const filePath = state.slots[slotKey];
  const slotEl = $(`slot-${slotKey}`);
  const imgEl = $(`img-${slotKey}`);
  const emptyEl = $(`empty-${slotKey}`);
  const pathEl = $(`path-${slotKey}`);
  const clearBtn = slotEl.querySelector(".view-clear");
  if (!filePath) {
    slotEl.classList.remove("filled");
    imgEl.hidden = true;
    imgEl.removeAttribute("src");
    emptyEl.hidden = false;
    pathEl.hidden = true;
    clearBtn.hidden = true;
    return;
  }
  slotEl.classList.add("filled");
  emptyEl.hidden = true;
  clearBtn.hidden = false;
  pathEl.hidden = false;
  pathEl.textContent = filePath.split("/").pop();
  const preview = state.previews[filePath];
  if (preview) {
    imgEl.src = preview;
    imgEl.hidden = false;
  } else {
    imgEl.hidden = true;
  }
}

function setSlot(slotKey, filePath, previewUrl) {
  state.slots[slotKey] = filePath || null;
  if (filePath && previewUrl) state.previews[filePath] = previewUrl;
  updateSlotUi(slotKey);
  const picker = $(`pick-${slotKey}`);
  if (picker && filePath) {
    if (![...picker.options].some((o) => o.value === filePath)) {
      picker.add(new Option(filePath.split("/").pop(), filePath));
    }
    picker.value = filePath;
  } else if (picker && !filePath) {
    picker.value = "";
  }
}

function renderSplitTray() {
  const wrap = $("split-tray-wrap");
  const tray = $("split-tray");
  if (!state.splitItems.length) {
    wrap.hidden = true;
    tray.innerHTML = "";
    return;
  }
  wrap.hidden = false;
  tray.innerHTML = "";
  for (const item of state.splitItems) {
    const box = document.createElement("div");
    box.className = "split-item";
    const name = document.createElement("div");
    name.className = "split-item-name";
    name.textContent = item.fileName || item.path.split("/").pop();
    box.append(name);
    const btns = document.createElement("div");
    btns.className = "row";
    for (const [viewKey, label] of [
      ["front", isZh ? "正" : "F"],
      ["left", isZh ? "左" : "L"],
      ["back", isZh ? "背" : "B"],
      ["right", isZh ? "右" : "R"],
    ]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.textContent = label;
      b.onclick = () => {
        setGenMode("multiview");
        setSlot(viewKey, item.path);
      };
      btns.append(b);
    }
    box.append(btns);
    tray.append(box);
  }
}

async function runCall(entry, args, opts = {}) {
  showNotice("");
  setProgress(opts.label || entry, 0.12);
  try {
    const res = await omg.call(entry, args, (progress) => {
      if (progress?.message) setProgress(progress.message, progress.fraction);
    });
    setProgress("");
    if (res?.data?.path || res?.data?.modelId) {
      showResult({ path: res.data.path, modelId: res.data.modelId });
      if (res.data.modelId) $("edit-model-id").value = res.data.modelId;
      if (res.data.path && res.data.path.endsWith(".glb")) {
        await refreshProjectAssets();
        $("edit-file").value = res.data.path;
        updateRigHint();
      }
    }
    if (opts.successText) showNotice(opts.successText, "good");
    else if (res?.text) showNotice(res.text, "good");
    return res;
  } catch (err) {
    setProgress("");
    showNotice(err instanceof Error ? err.message : String(err), "bad");
    throw err;
  }
}

async function refreshProjectAssets() {
  try {
    const res = await omg.call("project_assets", {});
    const items = Array.isArray(res?.data?.assets) ? res.data.assets : Array.isArray(res?.data) ? res.data : [];
    state.projectImages = items.filter((a) => /\.(png|jpe?g|webp)$/i.test(a.path || a.name || "")).map((a) => a.path);
    state.projectModels = items.filter((a) => /\.glb$/i.test(a.path || a.name || "")).map((a) => a.path);
    populateImagePickers();
    populateModelPicker();
  } catch {
    // Non-fatal if outside a project
  }
}

function populateSelect(el, placeholder, items) {
  const prev = el.value;
  el.innerHTML = "";
  el.add(new Option(placeholder, ""));
  for (const p of items) {
    el.add(new Option(p.replace(/^\.ohmygame\/media\/(plugins\/tripo-studio\/|imported\/|generated\/)?/, ""), p));
  }
  if (prev && items.includes(prev)) el.value = prev;
}

function populateImagePickers() {
  for (const id of ["pick-single", "pick-front", "pick-left", "pick-back", "pick-right", "retex-image", "retex-style"]) {
    populateSelect($(id), STR.pickProjectImg, state.projectImages);
  }
}

function populateModelPicker() {
  populateSelect($("edit-file"), STR.pickProjectGlb, state.projectModels);
  updateRigHint();
}

function activeEditSource() {
  const modelId = $("edit-model-id").value.trim();
  const file = $("edit-file").value.trim();
  if (modelId) return { modelId };
  if (file) return { file };
  return null;
}

function updateRigHint() {
  const src = activeEditSource();
  $("t-rig-source-hint").textContent = STR.rigSourceHint(src?.modelId || src?.file);
}

async function stageUploadedFile(file, slotKey, splitAfter = false) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
  const res = await runCall("tripo_studio_stage_image", { name: file.name, base64: dataUrl }, { label: `Uploading ${file.name}` });
  const relPath = res?.data?.path;
  if (!relPath) return;
  state.previews[relPath] = dataUrl;
  await refreshProjectAssets();
  if (splitAfter) {
    await doSplitImage(relPath);
  } else if (slotKey) {
    setSlot(slotKey, relPath, dataUrl);
  }
}

async function doSplitImage(filePath) {
  if (!state.signedIn) return showNotice(STR.needLogin, "warning");
  const res = await runCall("tripo_studio_split_image", { file: filePath });
  state.splitItems = res?.data?.images ?? [];
  renderSplitTray();
  await refreshProjectAssets();
}

async function doMake4Views(filePath) {
  if (!state.signedIn) return showNotice(STR.needLogin, "warning");
  const res = await runCall("tripo_studio_multiview_images", { file: filePath });
  await refreshProjectAssets();
  const map = res?.data?.viewMap ?? {};
  setGenMode("multiview");
  for (const v of ["front", "left", "back", "right"]) {
    if (map[v]) setSlot(v, map[v]);
  }
}

async function loadAuth() {
  try {
    const res = await omg.call("tripo_studio_status", {});
    const status = res?.data ?? {};
    state.signedIn = Boolean(status.signedIn);
    const badge = $("auth-badge");
    badge.textContent = state.signedIn ? STR.connected : status.pendingUrl ? STR.waiting : STR.disconnected;
    badge.setAttribute("tone", state.signedIn ? "good" : status.pendingUrl ? "warning" : "neutral");
    $("btn-auth-login").hidden = state.signedIn;
    $("auth-card").hidden = state.signedIn;
    $("btn-auth-logout").hidden = !state.signedIn;
    if (status.pendingUrl) {
      $("auth-url").value = status.pendingUrl;
      $("auth-pending").hidden = false;
    } else {
      $("auth-pending").hidden = true;
    }
    if (state.signedIn) {
      const bal = await omg.call("tripo_studio_balance", {}).catch(() => null);
      if (bal?.text) $("t-account-summary").textContent = bal.text;
    }
  } catch (err) {
    showNotice(err instanceof Error ? err.message : String(err), "bad");
  }
}

async function startOAuth() {
  $("auth-card").hidden = false;
  showNotice("");
  try {
    await omg.call("tripo_studio_login", {}, (progress) => {
      const m = /https?:\/\/\S+/.exec(String(progress?.message ?? ""));
      if (m) {
        $("auth-url").value = m[0];
        $("auth-pending").hidden = false;
      }
    });
    await loadAuth();
    showNotice(STR.connected, "good");
  } catch (err) {
    showNotice(err instanceof Error ? err.message : String(err), "bad");
    await loadAuth();
  }
}

function renderPartsChips() {
  const box = $("edit-parts-box");
  const list = $("edit-parts-chips");
  if (!state.detectedParts.length) {
    box.hidden = true;
    list.innerHTML = "";
    return;
  }
  box.hidden = false;
  list.innerHTML = "";
  for (const part of state.detectedParts) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = part;
    btn.setAttribute("aria-pressed", String(state.selectedParts.has(part)));
    btn.onclick = () => {
      if (state.selectedParts.has(part)) state.selectedParts.delete(part);
      else state.selectedParts.add(part);
      btn.setAttribute("aria-pressed", String(state.selectedParts.has(part)));
    };
    list.append(btn);
  }
}

function renderPresets() {
  const wrap = $("preset-chips");
  wrap.innerHTML = "";
  const q = $("preset-search").value.trim().toLowerCase();
  const filtered = state.presets.filter((p) => {
    const label = `${p.title ?? p.name ?? ""} ${p.motion_id ?? p.id ?? ""}`.toLowerCase();
    return !q || label.includes(q);
  });
  if (!filtered.length) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = STR.noPresets;
    wrap.append(p);
    return;
  }
  for (const item of filtered.slice(0, 80)) {
    const id = String(item.motion_id ?? item.id ?? "");
    const label = String(item.title ?? item.name ?? id.split(":").pop() ?? id);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = label;
    btn.title = id;
    btn.setAttribute("aria-pressed", String(state.selectedPresets.has(id)));
    btn.onclick = () => {
      if (state.selectedPresets.has(id)) {
        state.selectedPresets.delete(id);
      } else if (state.selectedPresets.size < 5) {
        state.selectedPresets.add(id);
      }
      btn.setAttribute("aria-pressed", String(state.selectedPresets.has(id)));
    };
    wrap.append(btn);
  }
}

function renderMotionSegments() {
  const wrap = $("motion-segments");
  wrap.innerHTML = "";
  state.motionSegments.forEach((seg, idx) => {
    const row = document.createElement("div");
    row.className = "seg-item";
    const inp = document.createElement("input");
    inp.type = "text";
    inp.value = seg.prompt;
    inp.placeholder = isZh ? `动作分段 ${idx + 1} 描述…` : `Segment ${idx + 1} motion…`;
    inp.oninput = () => (seg.prompt = inp.value);
    const dur = document.createElement("input");
    dur.type = "number";
    dur.min = "1";
    dur.max = "10";
    dur.value = String(seg.durationSeconds);
    dur.title = "Seconds (1–10)";
    dur.oninput = () => (seg.durationSeconds = Number(dur.value) || 3);
    const del = document.createElement("button");
    del.type = "button";
    del.className = "chip";
    del.textContent = "×";
    del.disabled = state.motionSegments.length <= 1;
    del.onclick = () => {
      state.motionSegments.splice(idx, 1);
      renderMotionSegments();
    };
    row.append(inp, dur, del);
    wrap.append(row);
  });
}

async function loadCloudAssets() {
  const box = $("cloud-assets");
  box.innerHTML = `<p class="muted">Loading…</p>`;
  try {
    const res = await omg.call("tripo_studio_assets", { pageSize: 20 });
    const models = res?.data?.models ?? [];
    box.innerHTML = "";
    if (!models.length) {
      box.innerHTML = `<p class="muted">${STR.noAssets}</p>`;
      return;
    }
    for (const item of models) {
      const id = String(item.model_id ?? item.id ?? "");
      const thumbUrl = item.image_url ?? item.preview_url ?? item.thumbnail_url;
      const card = document.createElement("div");
      card.className = "asset-card";
      const thumb = document.createElement("div");
      thumb.className = "asset-thumb";
      if (thumbUrl) {
        const img = document.createElement("img");
        img.src = thumbUrl;
        img.alt = "";
        thumb.append(img);
      } else {
        thumb.textContent = "3D";
      }
      const meta = document.createElement("div");
      meta.className = "asset-meta";
      const idEl = document.createElement("div");
      idEl.className = "asset-id";
      idEl.textContent = item.name || id;
      idEl.title = id;
      const acts = document.createElement("div");
      acts.className = "row";

      const pullBtn = document.createElement("omg-button");
      pullBtn.setAttribute("size", "sm");
      pullBtn.textContent = STR.pullGlb;
      pullBtn.onclick = () => void runCall("tripo_studio_export", { modelId: id, format: "glb" });

      const editBtn = document.createElement("omg-button");
      editBtn.setAttribute("size", "sm");
      editBtn.textContent = STR.sendEdit;
      editBtn.onclick = () => {
        $("edit-model-id").value = id;
        $("edit-file").value = "";
        switchTab("edit");
      };

      const rigBtn = document.createElement("omg-button");
      rigBtn.setAttribute("size", "sm");
      rigBtn.textContent = STR.sendRig;
      rigBtn.onclick = () => {
        $("edit-model-id").value = id;
        $("edit-file").value = "";
        switchTab("rig");
      };

      acts.append(pullBtn, editBtn, rigBtn);
      meta.append(idEl, acts);
      card.append(thumb, meta);
      box.append(card);
    }
  } catch (err) {
    box.innerHTML = `<p class="muted">${err instanceof Error ? err.message : String(err)}</p>`;
  }
}

async function loadCloudTasks() {
  const box = $("cloud-tasks");
  box.innerHTML = `<p class="muted">Loading…</p>`;
  try {
    const res = await omg.call("tripo_studio_tasks", { activeOnly: true, pageSize: 20 });
    const tasks = res?.data?.tasks ?? [];
    box.innerHTML = "";
    if (!tasks.length) {
      box.innerHTML = `<p class="muted">${STR.noTasks}</p>`;
      return;
    }
    for (const task of tasks) {
      const id = String(task.task_id ?? task.id ?? "");
      const row = document.createElement("div");
      row.className = "card-head";
      row.innerHTML = `<span class="asset-id">${task.task_type ?? task.type ?? "task"} · ${task.status ?? "running"} (${id.slice(0, 8)})</span>`;
      const cancel = document.createElement("omg-button");
      cancel.setAttribute("size", "sm");
      cancel.setAttribute("variant", "danger");
      cancel.textContent = STR.cancelTask;
      cancel.onclick = async () => {
        await runCall("tripo_studio_cancel", { taskId: id });
        await loadCloudTasks();
      };
      row.append(cancel);
      box.append(row);
    }
  } catch (err) {
    box.innerHTML = `<p class="muted">${err instanceof Error ? err.message : String(err)}</p>`;
  }
}

// --- Event wiring ---
for (const btn of document.querySelectorAll(".tab-btn")) {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
}
for (const btn of document.querySelectorAll("#gen-mode-seg button")) {
  btn.addEventListener("click", () => setGenMode(btn.dataset.mode));
}

$("gen-model").addEventListener("change", () => {
  delete $("gen-quad").dataset.touched;
  syncModelControls();
});
$("gen-quad").addEventListener("change", () => {
  $("gen-quad").dataset.touched = "1";
  syncModelControls();
});
$("gen-parts").addEventListener("change", syncModelControls);
$("gen-texture").addEventListener("change", syncModelControls);
$("gen-tex-mode").addEventListener("change", syncModelControls);

// View slot click + drag/drop + clear
const fileInput = $("hidden-file-input");
for (const slotKey of ["single", "front", "left", "back", "right"]) {
  const el = $(`slot-${slotKey}`);
  el.addEventListener("click", (e) => {
    if (e.target.closest(".view-clear")) return;
    state.pendingFileSlot = slotKey;
    state.splitAfterUpload = false;
    fileInput.value = "";
    fileInput.click();
  });
  el.addEventListener("dragover", (e) => {
    e.preventDefault();
    el.classList.add("drag-over");
  });
  el.addEventListener("dragleave", () => el.classList.remove("drag-over"));
  el.addEventListener("drop", (e) => {
    e.preventDefault();
    el.classList.remove("drag-over");
    const file = e.dataTransfer?.files?.[0];
    if (file) void stageUploadedFile(file, slotKey, false);
  });
  el.querySelector(".view-clear").addEventListener("click", (e) => {
    e.stopPropagation();
    setSlot(slotKey, null);
  });
  $(`pick-${slotKey}`).addEventListener("change", (e) => setSlot(slotKey, e.target.value || null));
}

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  if (file) void stageUploadedFile(file, state.pendingFileSlot, state.splitAfterUpload);
});

$("btn-make-4view").addEventListener("click", () => {
  if (!state.slots.single) return showNotice(STR.dropHint, "warning");
  void doMake4Views(state.slots.single);
});
$("btn-mv-from-front").addEventListener("click", () => {
  if (!state.slots.front) return showNotice(STR.slots.front, "warning");
  void doMake4Views(state.slots.front);
});
$("btn-split-sheet").addEventListener("click", () => {
  if (state.slots.single) void doSplitImage(state.slots.single);
  else {
    state.pendingFileSlot = null;
    state.splitAfterUpload = true;
    fileInput.value = "";
    fileInput.click();
  }
});
$("btn-mv-split-sheet").addEventListener("click", () => {
  state.pendingFileSlot = null;
  state.splitAfterUpload = true;
  fileInput.value = "";
  fileInput.click();
});
$("btn-upscale-img").addEventListener("click", async () => {
  if (!state.signedIn) return showNotice(STR.needLogin, "warning");
  if (!state.slots.single) return showNotice(STR.dropHint, "warning");
  const res = await runCall("tripo_studio_upscale_image", { file: state.slots.single });
  if (res?.data?.image?.path) {
    await refreshProjectAssets();
    setSlot("single", res.data.image.path);
  }
});

// Generate 3D Model
$("btn-generate").addEventListener("click", async () => {
  if (!state.signedIn) return showNotice(STR.needLogin, "warning");
  const payload = {
    model: $("gen-model").value,
    texture: !$("gen-parts").checked && $("gen-texture").checked,
  };
  const facesVal = $("gen-faces").value.trim();
  if (facesVal) payload.faces = Number(facesVal);
  if (!$("wrap-geo-quality").hidden) payload.geometryQuality = $("gen-geo-quality").value;
  if (!$("wrap-quad").hidden) payload.quad = $("gen-quad").checked;
  if (!$("wrap-symmetry").hidden && $("gen-symmetry").checked) payload.symmetry = true;
  if ($("gen-parts").checked) {
    payload.generateParts = true;
    payload.segmentationGranularity = $("gen-parts-gran").value;
  } else if (payload.texture) {
    payload.textureMode = $("gen-tex-mode").value;
    payload.textureResolution = $("gen-tex-res").value;
    payload.pbr = $("gen-pbr").checked;
    payload.delight = $("gen-delight").checked;
  }

  if (state.genMode === "text") {
    const prompt = $("gen-prompt").value.trim();
    if (!prompt) return showNotice(STR.promptLabel, "warning");
    payload.prompt = prompt;
    const neg = $("gen-neg").value.trim();
    if (neg && !$("gen-neg-wrap").hidden) payload.negativePrompt = neg;
  } else if (state.genMode === "image") {
    if (!state.slots.single) return showNotice(STR.dropHint, "warning");
    payload.images = [state.slots.single];
  } else {
    if (!state.slots.front) return showNotice(STR.slots.front, "warning");
    payload.front = state.slots.front;
    if (state.slots.left) payload.left = state.slots.left;
    if (state.slots.back) payload.back = state.slots.back;
    if (state.slots.right) payload.right = state.slots.right;
    if (!payload.left && !payload.back && !payload.right) {
      payload.images = [state.slots.front];
      delete payload.front;
    }
  }

  await runCall("tripo_studio_model", payload);
});

// Edit & Export controls
$("edit-file").addEventListener("change", () => {
  if ($("edit-file").value) $("edit-model-id").value = "";
  updateRigHint();
});
$("edit-model-id").addEventListener("input", updateRigHint);

$("btn-inspect-parts").addEventListener("click", async () => {
  if (!state.signedIn) return showNotice(STR.needLogin, "warning");
  const modelId = $("edit-model-id").value.trim();
  if (!modelId) return showNotice(STR.targetIdLabel, "warning");
  const res = await runCall("tripo_studio_asset", { modelId });
  state.detectedParts = res?.data?.partNames ?? [];
  state.selectedParts.clear();
  renderPartsChips();
});

$("retex-mode").addEventListener("change", () => {
  const isNative = $("retex-mode").value === "native";
  $("retex-res").disabled = isNative;
  if (isNative) $("retex-res").value = "2K";
});

$("btn-retexture").addEventListener("click", async () => {
  if (!state.signedIn) return showNotice(STR.needLogin, "warning");
  const src = activeEditSource();
  if (!src) return showNotice(STR.needModel, "warning");
  const prompt = $("retex-prompt").value.trim();
  const image = $("retex-image").value.trim();
  if (!prompt && !image) return showNotice(STR.retexPrompt, "warning");
  await runCall("tripo_studio_retexture", {
    ...src,
    ...(prompt ? { prompt } : { image }),
    ...($("retex-style").value ? { styleImage: $("retex-style").value } : {}),
    ...(state.selectedParts.size ? { partNames: [...state.selectedParts] } : {}),
    textureMode: $("retex-mode").value,
    textureResolution: $("retex-res").value,
    pbr: $("retex-pbr").checked,
    delight: $("retex-delight").checked,
  });
});

$("btn-tex-4k").addEventListener("click", () => {
  const src = activeEditSource();
  if (!src) return showNotice(STR.needModel, "warning");
  void runCall("tripo_studio_upscale_texture", { ...src, textureResolution: "4K" });
});
$("btn-tex-8k").addEventListener("click", () => {
  const src = activeEditSource();
  if (!src) return showNotice(STR.needModel, "warning");
  void runCall("tripo_studio_upscale_texture", { ...src, textureResolution: "8K" });
});
$("btn-pbr-only").addEventListener("click", () => {
  const src = activeEditSource();
  if (!src) return showNotice(STR.needModel, "warning");
  void runCall("tripo_studio_pbr", src);
});
$("btn-uv-only").addEventListener("click", () => {
  const src = activeEditSource();
  if (!src) return showNotice(STR.needModel, "warning");
  void runCall("tripo_studio_uv", src);
});

$("btn-lowpoly").addEventListener("click", () => {
  const src = activeEditSource();
  if (!src) return showNotice(STR.needModel, "warning");
  void runCall("tripo_studio_lowpoly", {
    ...src,
    version: $("lp-version").value,
    faces: Number($("lp-faces").value) || 4000,
    quad: $("lp-quad").checked,
    bake: $("lp-bake").checked,
    smartUv: $("lp-smart-uv").checked,
    ...(state.selectedParts.size ? { partNames: [...state.selectedParts] } : {}),
  });
});

$("btn-remesh").addEventListener("click", () => {
  const src = activeEditSource();
  if (!src) return showNotice(STR.needModel, "warning");
  void runCall("tripo_studio_remesh", {
    ...src,
    faces: Number($("lp-faces").value) || 10000,
    quad: $("lp-quad").checked,
  });
});

$("btn-segment").addEventListener("click", async () => {
  const src = activeEditSource();
  if (!src) return showNotice(STR.needModel, "warning");
  const res = await runCall("tripo_studio_segment", { ...src, granularity: $("seg-gran").value });
  state.detectedParts = res?.data?.partNames ?? [];
  state.selectedParts.clear();
  renderPartsChips();
});

$("btn-complete").addEventListener("click", () => {
  const src = activeEditSource();
  if (!src) return showNotice(STR.needModel, "warning");
  void runCall("tripo_studio_complete", {
    ...src,
    ...(state.selectedParts.size ? { partNames: [...state.selectedParts] } : {}),
  });
});

$("exp-format").addEventListener("change", () => {
  $("wrap-exp-fbx").hidden = $("exp-format").value !== "fbx";
});

$("btn-export").addEventListener("click", () => {
  const src = activeEditSource();
  if (!src) return showNotice(STR.needModel, "warning");
  const fmt = $("exp-format").value;
  const texSize = $("exp-tex-size").value;
  const orient = $("exp-orient").value;
  void runCall("tripo_studio_export", {
    ...src,
    format: fmt,
    ...(fmt === "fbx" ? { fbxPreset: $("exp-fbx-preset").value } : {}),
    ...(texSize ? { textureSize: Number(texSize) } : {}),
    ...(orient ? { orientation: orient } : {}),
    ...($("exp-pack-uv").checked ? { packUv: true } : {}),
  });
});

// Rig & Motion
$("btn-rig-only").addEventListener("click", () => {
  const src = activeEditSource();
  if (!src) return showNotice(STR.needModel, "warning");
  void runCall("tripo_studio_rig", { ...src, topology: $("rig-topology").value, spec: $("rig-spec").value });
});

$("btn-load-presets").addEventListener("click", async () => {
  if (!state.signedIn) return showNotice(STR.needLogin, "warning");
  const res = await runCall("tripo_studio_presets", { topology: $("rig-topology").value });
  state.presets = res?.data?.presets ?? [];
  state.selectedPresets.clear();
  renderPresets();
});
$("preset-search").addEventListener("input", renderPresets);

$("btn-apply-presets").addEventListener("click", () => {
  const src = activeEditSource();
  if (!src) return showNotice(STR.needModel, "warning");
  const moves = state.selectedPresets.size ? [...state.selectedPresets] : ["idle", "walk"];
  void runCall("tripo_studio_animate", { ...src, topology: $("rig-topology").value, spec: $("rig-spec").value, moves });
});

$("btn-add-segment").addEventListener("click", () => {
  if (state.motionSegments.length >= 5) return;
  state.motionSegments.push({ prompt: "", durationSeconds: 3 });
  renderMotionSegments();
});

$("btn-run-motion").addEventListener("click", () => {
  const src = activeEditSource();
  if (!src) return showNotice(STR.needModel, "warning");
  const segments = state.motionSegments.filter((s) => s.prompt.trim());
  if (!segments.length) return showNotice(STR.t2mTitle, "warning");
  void runCall("tripo_studio_motion", {
    ...src,
    segments,
    topology: $("rig-topology").value,
    spec: $("rig-spec").value,
  });
});

// Cloud library & account
$("btn-load-assets").addEventListener("click", () => void loadCloudAssets());
$("btn-load-tasks").addEventListener("click", () => void loadCloudTasks());
$("btn-auth-login").addEventListener("click", () => void startOAuth());
$("btn-auth-start").addEventListener("click", () => void startOAuth());
$("btn-auth-copy").addEventListener("click", async () => {
  const url = $("auth-url").value.trim();
  if (!url) return;
  await omg.copy(url);
  showNotice(STR.copied, "good");
});
$("btn-auth-complete").addEventListener("click", async () => {
  const url = $("auth-callback").value.trim();
  if (!url) return;
  await runCall("tripo_studio_login_complete", { callbackUrl: url });
  $("auth-callback").value = "";
  await loadAuth();
});
$("btn-auth-logout").addEventListener("click", async () => {
  await runCall("tripo_studio_logout", {});
  await loadAuth();
});
$("btn-refresh-all").addEventListener("click", () => {
  void loadAuth();
  void refreshProjectAssets();
});

// Result quick actions
$("btn-add-canvas").addEventListener("click", async () => {
  if (!state.lastResult?.path) return;
  try {
    await omg.call("canvas_edit", {
      edits: [{ op: "add", type: "asset", path: state.lastResult.path, title: state.lastResult.path.split("/").pop() }],
    });
    showNotice(STR.addedCanvas, "good");
  } catch (err) {
    showNotice(err instanceof Error ? err.message : String(err), "bad");
  }
});
$("btn-send-edit").addEventListener("click", () => switchTab("edit"));
$("btn-send-rig").addEventListener("click", () => switchTab("rig"));

// Initialize
applyLabels();
syncModelControls();
renderPresets();
renderMotionSegments();
void loadAuth();
void refreshProjectAssets();
