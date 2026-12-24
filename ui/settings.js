// Settings page controller for the Tripo Studio plugin.
const isZh = (document.documentElement.lang || "").toLowerCase().startsWith("zh");

const STR = isZh
  ? {
      heading: "Tripo Studio",
      subtitle: "通过 OAuth 2.1 授权你的 Tripo Studio 个人账号，即可直接在画布 3D 模型节点和 omg gen 3d 中消耗网页订阅积分（含 Pro / Advanced / Max），无需额外购买 API Key。",
      signIn: "登录 Tripo Studio",
      signingIn: "等待浏览器授权…",
      refresh: "刷新状态",
      signOut: "退出登录",
      connected: "已连接",
      disconnected: "未登录",
      waiting: "等待授权",
      toolsLabel: "MCP 工具数",
      modelsLabel: "Studio 模型",
      tasksLabel: "进行中任务",
      creditNote: "Tripo Studio MCP 服务端暂未开放积分余额查询接口，剩余积分可在 studio.tripo3d.ai 查看；生成时会自动扣减你的个人订阅积分。",
      creditLine: (credits, plan) => `当前 Studio 积分：${credits.toLocaleString()}${plan ? `（${plan}）` : ""}`,
      pendingHint: "复制下方短链接并在浏览器中打开确认；确认后此页面会自动完成连接。",
      copyLink: "复制登录链接",
      copied: "已复制，请在浏览器打开完成授权",
      manualSummary: "远程/手机浏览器？手动粘贴回调链接",
      complete: "完成授权",
      canvasTitle: "在画布中使用",
      canvasDesc: "登录成功后，在任意项目画布中添加 3D 模型节点，在模型列表选择 Tripo HD v3.5 或 Tripo Smart Mesh P2 / P1 即可直接点生成并消耗 Studio 积分。",
      signedInOk: "已成功连接 Tripo Studio，现在可以在画布 3D 节点中直接选择 Tripo Studio 模型。",
      signedOutOk: "已退出 Tripo Studio 并清除本地授权令牌。",
    }
  : {
      heading: "Tripo Studio",
      subtitle: "Authorize your personal Tripo Studio account via OAuth 2.1 to spend your Studio subscription credits directly in Canvas 3D Model nodes and `omg gen 3d` — no developer API key required.",
      signIn: "Sign in with Tripo Studio",
      signingIn: "Waiting for browser…",
      refresh: "Refresh status",
      signOut: "Sign out",
      connected: "Connected",
      disconnected: "Not signed in",
      waiting: "Awaiting approval",
      toolsLabel: "MCP Tools",
      modelsLabel: "Studio Models",
      tasksLabel: "Active Tasks",
      creditNote: "Tripo Studio MCP does not expose a credit-balance endpoint yet — check your exact credit balance at studio.tripo3d.ai. Generations automatically spend your personal Studio subscription credits.",
      creditLine: (credits, plan) => `Studio balance: ${credits.toLocaleString()} credits${plan ? ` (${plan})` : ""}`,
      pendingHint: "Copy this short link and open it in your browser to approve access. This page updates automatically once approved.",
      copyLink: "Copy sign-in link",
      copied: "Copied! Open it in your browser to approve.",
      manualSummary: "Remote browser? Paste callback URL manually",
      complete: "Complete",
      canvasTitle: "Using on Canvas",
      canvasDesc: "After signing in, add a 3D Model node on any project Canvas and choose Tripo HD v3.5 or Tripo Smart Mesh P2 / P1 from the model selector to generate with your Studio credits.",
      signedInOk: "Connected to Tripo Studio. Select Tripo Studio in any Canvas 3D Model node to generate.",
      signedOutOk: "Signed out of Tripo Studio and cleared saved tokens.",
    };

const $ = (id) => document.getElementById(id);
const badge = $("status-badge");
const btnLogin = $("btn-login");
const btnRefresh = $("btn-refresh");
const btnLogout = $("btn-logout");
const btnCopy = $("btn-copy");
const btnComplete = $("btn-complete");
const authUrlInput = $("auth-url");
const callbackInput = $("callback-input");
const signedInPanel = $("signed-in-panel");
const pendingPanel = $("pending-panel");
const creditNote = $("t-credit-note");
const notice = $("notice");
const valTools = $("val-tools");
const valModels = $("val-models");
const valTasks = $("val-tasks");

$("t-heading").textContent = STR.heading;
$("t-subtitle").textContent = STR.subtitle;
btnLogin.textContent = STR.signIn;
btnRefresh.textContent = STR.refresh;
btnLogout.textContent = STR.signOut;
$("t-tools-label").textContent = STR.toolsLabel;
$("t-models-label").textContent = STR.modelsLabel;
$("t-tasks-label").textContent = STR.tasksLabel;
$("t-pending-hint").textContent = STR.pendingHint;
btnCopy.textContent = STR.copyLink;
$("manual-disclosure").setAttribute("summary", STR.manualSummary);
btnComplete.textContent = STR.complete;
$("t-canvas-title").textContent = STR.canvasTitle;
$("t-canvas-desc").textContent = STR.canvasDesc;

function showNotice(text, tone = "info") {
  if (!text) {
    notice.hidden = true;
    return;
  }
  notice.setAttribute("tone", tone);
  notice.textContent = text;
  notice.hidden = false;
}

function setSignedInView(status) {
  const signedIn = Boolean(status?.signedIn);
  badge.textContent = signedIn ? STR.connected : status?.pendingUrl ? STR.waiting : STR.disconnected;
  badge.setAttribute("tone", signedIn ? "good" : status?.pendingUrl ? "warning" : "neutral");
  btnLogin.hidden = signedIn;
  btnRefresh.hidden = !signedIn;
  btnLogout.hidden = !signedIn;
  signedInPanel.hidden = !signedIn;
  creditNote.hidden = !signedIn;
  if (signedIn) {
    pendingPanel.hidden = true;
  } else if (status?.pendingUrl) {
    authUrlInput.value = status.pendingUrl;
    pendingPanel.hidden = false;
  } else {
    pendingPanel.hidden = true;
  }
}

async function refreshAccountDetails() {
  try {
    const res = await omg.call("tripo_studio_balance", {});
    const data = res?.data ?? {};
    valTools.textContent = typeof data.toolCount === "number" ? String(data.toolCount) : "—";
    valModels.textContent = typeof data.recentModels === "number" ? `${data.recentModels}${data.hasMoreModels ? "+" : ""}` : "—";
    valTasks.textContent = typeof data.activeTasks === "number" ? String(data.activeTasks) : "—";
    creditNote.textContent =
      typeof data.credits === "number" ? STR.creditLine(data.credits, data.plan) : STR.creditNote;
    creditNote.hidden = false;
  } catch (err) {
    showNotice(err instanceof Error ? err.message : String(err), "bad");
  }
}

async function loadStatus() {
  try {
    const res = await omg.call("tripo_studio_status", {});
    setSignedInView(res.data);
    if (res.data?.signedIn) {
      await refreshAccountDetails();
    }
  } catch (err) {
    showNotice(err instanceof Error ? err.message : String(err), "bad");
  }
}

btnLogin.addEventListener("click", async () => {
  showNotice("");
  btnLogin.disabled = true;
  btnLogin.textContent = STR.signingIn;
  badge.textContent = STR.waiting;
  badge.setAttribute("tone", "warning");
  try {
    await omg.call("tripo_studio_login", {}, (progress) => {
      const msg = String(progress?.message ?? "");
      const match = /https?:\/\/\S+/.exec(msg);
      if (match) {
        authUrlInput.value = match[0];
        pendingPanel.hidden = false;
      }
    });
    showNotice(STR.signedInOk, "good");
    await loadStatus();
  } catch (err) {
    showNotice(err instanceof Error ? err.message : String(err), "bad");
    await loadStatus();
  } finally {
    btnLogin.disabled = false;
    btnLogin.textContent = STR.signIn;
  }
});

btnCopy.addEventListener("click", async () => {
  const url = String(authUrlInput.value || "").trim();
  if (!url) return;
  try {
    await omg.copy(url);
    showNotice(STR.copied, "info");
  } catch (err) {
    showNotice(err instanceof Error ? err.message : String(err), "bad");
  }
});

btnComplete.addEventListener("click", async () => {
  const callbackUrl = String(callbackInput.value || "").trim();
  if (!callbackUrl) return;
  btnComplete.disabled = true;
  try {
    await omg.call("tripo_studio_login_complete", { callbackUrl });
    callbackInput.value = "";
    showNotice(STR.signedInOk, "good");
    await loadStatus();
  } catch (err) {
    showNotice(err instanceof Error ? err.message : String(err), "bad");
  } finally {
    btnComplete.disabled = false;
  }
});

btnRefresh.addEventListener("click", async () => {
  btnRefresh.disabled = true;
  showNotice("");
  try {
    await refreshAccountDetails();
  } finally {
    btnRefresh.disabled = false;
  }
});

btnLogout.addEventListener("click", async () => {
  btnLogout.disabled = true;
  try {
    await omg.call("tripo_studio_logout", {});
    valTools.textContent = "—";
    valModels.textContent = "—";
    valTasks.textContent = "—";
    showNotice(STR.signedOutOk, "info");
    await loadStatus();
  } catch (err) {
    showNotice(err instanceof Error ? err.message : String(err), "bad");
  } finally {
    btnLogout.disabled = false;
  }
});

void loadStatus();
