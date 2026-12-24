// Settings page controller for the Tripo Studio plugin.
const isZh = (document.documentElement.lang || "").toLowerCase().startsWith("zh");

const STR = isZh
  ? {
      heading: "Tripo Studio",
      subtitle: "通过 OAuth 2.1 授权你的 Tripo Studio 个人账号，即可直接在画布 3D 模型节点和 omg gen 3d 中消耗网页订阅积分（含 Pro / Advanced / Max），无需额外购买 API Key。",
      signIn: "登录 Tripo Studio",
      signingIn: "等待浏览器授权…",
      refresh: "刷新余额",
      signOut: "退出登录",
      connected: "已登录",
      disconnected: "未登录",
      waiting: "等待授权",
      creditsLabel: "Studio 积分",
      planLabel: "订阅 / 会话",
      toolsLabel: "MCP 工具数",
      pendingHint: "复制下方授权链接并在浏览器中打开确认；确认后此页面会自动完成连接。",
      copyLink: "复制登录链接",
      copied: "已复制，请在浏览器打开完成授权",
      manualSummary: "远程/手机浏览器？手动粘贴回调链接",
      complete: "完成授权",
      canvasTitle: "在画布中使用",
      canvasDesc: "登录成功后，在任意项目画布中添加 3D 模型节点，在模型列表选择 Tripo HD v3.5 或 Tripo Smart Mesh P2 / P1 即可直接点生成并消耗 Studio 积分。",
      autoRefresh: "自动续期",
      sessionActive: "会话有效",
      signedInOk: "已成功登录 Tripo Studio，现在可以在画布 3D 节点中直接选择 Tripo Studio 模型。",
      signedOutOk: "已退出 Tripo Studio 并清除本地授权令牌。",
    }
  : {
      heading: "Tripo Studio",
      subtitle: "Authorize your personal Tripo Studio account via OAuth 2.1 to spend your Studio subscription credits directly in Canvas 3D Model nodes and `omg gen 3d` — no developer API key required.",
      signIn: "Sign in with Tripo Studio",
      signingIn: "Waiting for browser…",
      refresh: "Refresh balance",
      signOut: "Sign out",
      connected: "Connected",
      disconnected: "Not signed in",
      waiting: "Awaiting approval",
      creditsLabel: "Studio Credits",
      planLabel: "Plan / Session",
      toolsLabel: "MCP Tools",
      pendingHint: "Copy this link and open it in your browser to approve access. This page updates automatically once approved.",
      copyLink: "Copy sign-in link",
      copied: "Copied! Open it in your browser to approve.",
      manualSummary: "Remote browser? Paste callback URL manually",
      complete: "Complete",
      canvasTitle: "Using on Canvas",
      canvasDesc: "After signing in, add a 3D Model node on any project Canvas and choose Tripo HD v3.5 or Tripo Smart Mesh P2 / P1 from the model selector to generate with your Studio credits.",
      autoRefresh: "Auto-refresh",
      sessionActive: "Active",
      signedInOk: "Signed in to Tripo Studio. Select Tripo Studio in any Canvas 3D Model node to generate.",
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
const notice = $("notice");
const valCredits = $("val-credits");
const valPlan = $("val-plan");
const valTools = $("val-tools");

// Apply localized labels.
$("t-heading").textContent = STR.heading;
$("t-subtitle").textContent = STR.subtitle;
btnLogin.textContent = STR.signIn;
btnRefresh.textContent = STR.refresh;
btnLogout.textContent = STR.signOut;
$("t-credits-label").textContent = STR.creditsLabel;
$("t-plan-label").textContent = STR.planLabel;
$("t-tools-label").textContent = STR.toolsLabel;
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
  if (signedIn) {
    pendingPanel.hidden = true;
    valPlan.textContent = status.hasRefreshToken ? STR.autoRefresh : STR.sessionActive;
  } else if (status?.pendingUrl) {
    authUrlInput.value = status.pendingUrl;
    pendingPanel.hidden = false;
  } else {
    pendingPanel.hidden = true;
  }
}

async function refreshAccountDetails() {
  let firstError = "";
  const [bal, tools] = await Promise.all([
    omg.call("tripo_studio_balance", {}).catch((err) => {
      firstError = firstError || (err instanceof Error ? err.message : String(err));
      return null;
    }),
    omg.call("tripo_studio_tools", {}).catch((err) => {
      firstError = firstError || (err instanceof Error ? err.message : String(err));
      return null;
    }),
  ]);
  if (bal?.data) {
    if (typeof bal.data.credits === "number") {
      valCredits.textContent = bal.data.credits.toLocaleString();
    } else {
      valCredits.textContent = bal.data.connected ? "OK" : "—";
    }
    if (bal.data.plan) valPlan.textContent = String(bal.data.plan);
  }
  if (tools?.data && typeof tools.data.count === "number") {
    valTools.textContent = String(tools.data.count);
  }
  if (firstError) {
    showNotice(firstError, "bad");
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
    valCredits.textContent = "—";
    valPlan.textContent = "—";
    valTools.textContent = "—";
    showNotice(STR.signedOutOk, "info");
    await loadStatus();
  } catch (err) {
    showNotice(err instanceof Error ? err.message : String(err), "bad");
  } finally {
    btnLogout.disabled = false;
  }
});

void loadStatus();
