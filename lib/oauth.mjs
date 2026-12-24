// OAuth 2.1 PKCE + RFC 7591 Dynamic Client Registration + refresh-token lifecycle for Tripo Studio MCP.
// Tokens are stored owner-only (0o600) in <host.data>/auth.json, never inside a project and never printed.
import { createHash, randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

export const DEFAULT_MCP_URL = "https://msapi.tripo3d.ai/mcp";
const DEFAULT_OAUTH_ORIGIN = "https://oauth.tripo3d.ai";
const DEFAULT_SCOPES = [
  "openid",
  "offline_access",
  "asset:read",
  "asset:download",
  "asset:upload",
  "asset:create",
  "asset:edit",
  "task:read",
  "task:cancel",
  "billing:read",
].join(" ");

const AUTH_FILE = "auth.json";
const PENDING_FILE = "pending-auth.json";
const ENDPOINT_FILE = "endpoint.json";
const LOGIN_TIMEOUT_MS = 5 * 60_000;
const REFRESH_SKEW_MS = 90_000;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

const isRecord = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const b64url = (bytes) => Buffer.from(bytes).toString("base64url");

export function isLoopbackUrl(raw) {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function isSafeOAuthUrl(raw) {
  if (typeof raw !== "string") return false;
  try {
    const parsed = new URL(raw);
    if (parsed.username || parsed.password) return false;
    return parsed.protocol === "https:" || (parsed.protocol === "http:" && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase()));
  } catch {
    return false;
  }
}

function dataPath(host, file) {
  if (typeof host?.data !== "string" || !host.data) return undefined;
  return path.join(host.data, file);
}

export async function readJsonFile(file) {
  if (!file) return undefined;
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return undefined;
  }
  try {
    const parsed = JSON.parse(text);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export async function writeJsonFile(file, value, mode = 0o600) {
  if (!file) return;
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode });
    if (process.platform !== "win32") await chmod(tmp, mode).catch(() => {});
    for (let tries = 0; ; tries++) {
      try {
        await rename(tmp, file);
        return;
      } catch (cause) {
        if (tries >= 10 || process.platform !== "win32" || !["EPERM", "EACCES", "EBUSY"].includes(cause?.code)) throw cause;
        await new Promise((r) => setTimeout(r, 25));
      }
    }
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

/** Resolves the MCP endpoint URL (defaults to production Tripo Studio MCP; allows loopback override in tests). */
export async function resolveMcpUrl(host) {
  const override = await readJsonFile(dataPath(host, ENDPOINT_FILE));
  if (typeof override?.mcpUrl === "string" && isLoopbackUrl(override.mcpUrl)) {
    return override.mcpUrl;
  }
  return DEFAULT_MCP_URL;
}

/** Discovers RFC 9728 protected-resource and RFC 8414 authorization-server metadata. */
export async function discoverOAuth(host, mcpUrl) {
  const parsed = new URL(mcpUrl);
  let resource = new URL(mcpUrl);
  resource.hash = "";
  let resourceStr = resource.toString();
  let authOrigin = isLoopbackUrl(mcpUrl) ? parsed.origin : DEFAULT_OAUTH_ORIGIN;
  let scope = DEFAULT_SCOPES;

  const tryJson = async (url) => {
    if (!isSafeOAuthUrl(url)) return undefined;
    try {
      const res = await host.fetch(url, { headers: { Accept: "application/json" }, timeoutMs: 10_000 });
      if (!res.ok) return undefined;
      const body = await res.json();
      return isRecord(body) ? body : undefined;
    } catch {
      return undefined;
    }
  };

  const prCandidates = [
    `${parsed.origin}/.well-known/oauth-protected-resource${parsed.pathname === "/" ? "" : parsed.pathname}`,
    `${parsed.origin}/.well-known/oauth-protected-resource`,
  ];
  for (const candidate of prCandidates) {
    const meta = await tryJson(candidate);
    if (!meta) continue;
    if (isSafeOAuthUrl(meta.resource)) resourceStr = meta.resource;
    const server = Array.isArray(meta.authorization_servers) ? meta.authorization_servers.find(isSafeOAuthUrl) : undefined;
    if (server) authOrigin = server.replace(/\/+$/, "");
    if (Array.isArray(meta.scopes_supported)) {
      const supported = meta.scopes_supported.filter((s) => typeof s === "string" && s.length > 0);
      if (supported.length) scope = supported.join(" ");
    }
    break;
  }

  const authUrl = new URL(authOrigin);
  const authPath = authUrl.pathname.replace(/\/+$/, "");
  const asCandidates = [
    ...(authPath ? [`${authUrl.origin}/.well-known/oauth-authorization-server${authPath}`] : []),
    `${authUrl.origin}/.well-known/oauth-authorization-server`,
    ...(authPath ? [`${authUrl.origin}/.well-known/openid-configuration${authPath}`] : []),
    `${authUrl.origin}/.well-known/openid-configuration`,
  ];
  for (const candidate of asCandidates) {
    const meta = await tryJson(candidate);
    if (meta && isSafeOAuthUrl(meta.authorization_endpoint) && isSafeOAuthUrl(meta.token_endpoint)) {
      return {
        resource: resourceStr,
        scope,
        authorizationEndpoint: meta.authorization_endpoint,
        tokenEndpoint: meta.token_endpoint,
        ...(isSafeOAuthUrl(meta.registration_endpoint) ? { registrationEndpoint: meta.registration_endpoint } : {}),
        ...(isSafeOAuthUrl(meta.revocation_endpoint) ? { revocationEndpoint: meta.revocation_endpoint } : {}),
      };
    }
  }

  if (isLoopbackUrl(mcpUrl)) {
    throw new Error(`Could not discover OAuth metadata from ${parsed.origin}.`);
  }
  return {
    resource: resourceStr,
    scope,
    authorizationEndpoint: `${DEFAULT_OAUTH_ORIGIN}/oauth2/auth`,
    tokenEndpoint: `${DEFAULT_OAUTH_ORIGIN}/oauth2/token`,
    registrationEndpoint: `${DEFAULT_OAUTH_ORIGIN}/oauth2/register`,
    revocationEndpoint: `${DEFAULT_OAUTH_ORIGIN}/oauth2/revoke`,
  };
}

/** Registers a public PKCE client via RFC 7591 Dynamic Client Registration. */
async function registerClient(host, registrationEndpoint, redirectUri) {
  if (!registrationEndpoint) return "ohmygame-tripo-studio";
  const res = await host.fetch(registrationEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_name: "OhMyGame Tripo Studio",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
    timeoutMs: 15_000,
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || typeof payload?.client_id !== "string" || !payload.client_id) {
    const detail = payload?.error_description ?? payload?.error ?? `HTTP ${res.status}`;
    throw new Error(`Tripo OAuth client registration failed: ${detail}`);
  }
  return payload.client_id;
}

async function exchangeToken(host, tokenEndpoint, params) {
  const body = new URLSearchParams(params).toString();
  const res = await host.fetch(tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
    timeoutMs: 15_000,
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || typeof payload?.access_token !== "string" || !payload.access_token) {
    const detail = payload?.error_description ?? payload?.error ?? `HTTP ${res.status}`;
    const err = new Error(`Tripo OAuth token request failed: ${detail}`);
    err.status = res.status;
    err.oauthError = typeof payload?.error === "string" ? payload.error : undefined;
    throw err;
  }
  const expiresIn = typeof payload.expires_in === "number" && Number.isFinite(payload.expires_in) ? payload.expires_in : 3600;
  return {
    accessToken: payload.access_token,
    refreshToken: typeof payload.refresh_token === "string" && payload.refresh_token ? payload.refresh_token : undefined,
    expiresAt: Date.now() + expiresIn * 1000,
    scope: typeof payload.scope === "string" ? payload.scope : undefined,
  };
}

// Active in-process login session so `login_complete` can manually settle an in-flight `login` call.
let activeLogin = null;
// Single-flight refresh promise per data dir so parallel Canvas runs never race token rotation.
const activeRefreshes = new Map();

export async function readAuth(host) {
  const record = await readJsonFile(dataPath(host, AUTH_FILE));
  if (!record || typeof record.accessToken !== "string" || !record.accessToken) return undefined;
  return record;
}

export async function readPendingAuth(host) {
  const record = await readJsonFile(dataPath(host, PENDING_FILE));
  if (!record || typeof record.authorizationUrl !== "string") return undefined;
  const age = Date.now() - Date.parse(record.startedAt ?? "");
  if (!Number.isFinite(age) || age > LOGIN_TIMEOUT_MS) {
    await rm(dataPath(host, PENDING_FILE), { force: true }).catch(() => {});
    return undefined;
  }
  return record;
}

export async function getAuthStatus(host) {
  const auth = await readAuth(host);
  const pending = auth ? undefined : await readPendingAuth(host);
  if (!auth) {
    return {
      signedIn: false,
      ...(pending ? { pendingUrl: pending.startUrl ?? pending.authorizationUrl, directAuthUrl: pending.authorizationUrl, pendingStartedAt: pending.startedAt } : {}),
    };
  }
  const expiresAt = typeof auth.expiresAt === "number" ? auth.expiresAt : undefined;
  return {
    signedIn: true,
    hasRefreshToken: Boolean(auth.refreshToken),
    ...(expiresAt ? { expiresAt: new Date(expiresAt).toISOString(), expired: Date.now() >= expiresAt } : {}),
    ...(typeof auth.signedInAt === "string" ? { signedInAt: auth.signedInAt } : {}),
  };
}

/** Returns a valid Bearer access token, refreshing automatically when near expiry or forced after 401. */
export async function getAccessToken(host, { forceRefresh = false } = {}) {
  const auth = await readAuth(host);
  if (!auth) {
    throw new Error("Not signed in to Tripo Studio. Open Settings → Plugins → Tripo Studio or run `omg tripo-studio login`.");
  }
  const needsRefresh = forceRefresh || (typeof auth.expiresAt === "number" && Date.now() >= auth.expiresAt - REFRESH_SKEW_MS);
  if (!needsRefresh) return auth.accessToken;
  if (!auth.refreshToken || !auth.tokenEndpoint || !auth.clientId) {
    if (!forceRefresh && typeof auth.expiresAt === "number" && Date.now() < auth.expiresAt) return auth.accessToken;
    throw new Error("Tripo Studio session expired. Sign in again in Settings → Plugins → Tripo Studio or run `omg tripo-studio login`.");
  }

  const key = dataPath(host, AUTH_FILE) ?? "default";
  if (activeRefreshes.has(key)) return activeRefreshes.get(key);
  const job = (async () => {
    try {
      const fresh = await exchangeToken(host, auth.tokenEndpoint, {
        grant_type: "refresh_token",
        refresh_token: auth.refreshToken,
        client_id: auth.clientId,
        ...(auth.resource ? { resource: auth.resource } : {}),
      });
      const updated = {
        ...auth,
        accessToken: fresh.accessToken,
        refreshToken: fresh.refreshToken ?? auth.refreshToken,
        expiresAt: fresh.expiresAt,
        ...(fresh.scope ? { scope: fresh.scope } : {}),
        refreshedAt: new Date().toISOString(),
      };
      await writeJsonFile(dataPath(host, AUTH_FILE), updated, 0o600);
      return updated.accessToken;
    } catch (cause) {
      if (cause?.oauthError === "invalid_grant") {
        await rm(dataPath(host, AUTH_FILE), { force: true }).catch(() => {});
        throw new Error("Tripo Studio session was revoked or expired. Sign in again via Settings → Plugins → Tripo Studio or `omg tripo-studio login`.");
      }
      throw cause;
    } finally {
      activeRefreshes.delete(key);
    }
  })();
  activeRefreshes.set(key, job);
  return job;
}

function htmlPage(title, heading, message, ok) {
  const accent = ok ? "#22c55e" : "#ef4444";
  return `<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#111319;color:#e5e7eb;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px}.card{max-width:440px;background:#1a1d26;border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:28px;text-align:center}.dot{width:12px;height:12px;border-radius:999px;background:${accent};display:inline-block;margin-right:8px}h1{font-size:18px;margin:0 0 10px;display:flex;align-items:center;justify-content:center}p{font-size:14px;line-height:1.6;color:#9ca3af;margin:0}</style><div class="card"><h1><span class="dot"></span>${heading}</h1><p>${message}</p></div>`;
}

/** Runs interactive OAuth 2.1 PKCE login with loopback callback and manual fallback. */
export async function loginFlow(host) {
  if (activeLogin) {
    activeLogin.cancel("Superseded by a new login attempt.");
    activeLogin = null;
  }
  const mcpUrl = await resolveMcpUrl(host);
  host.progress("Discovering Tripo Studio OAuth endpoints");
  const meta = await discoverOAuth(host, mcpUrl);

  const state = randomBytes(16).toString("hex");
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());

  let finishResolve;
  let finishReject;
  const done = new Promise((resolve, reject) => {
    finishResolve = resolve;
    finishReject = reject;
  });

  let settled = false;
  let exchanging = false;
  let clientId = "";
  let redirectUri = "";
  let server;
  let timeout;

  const cleanup = async () => {
    clearTimeout(timeout);
    if (server) {
      const s = server;
      server = null;
      s.close();
      // Give the active HTTP callback response a brief moment to flush before closing idle keep-alive sockets.
      setTimeout(() => s.closeAllConnections?.(), 150).unref?.();
    }
    await rm(dataPath(host, PENDING_FILE), { force: true }).catch(() => {});
  };

  const settleOk = async (tokens) => {
    if (settled) return;
    settled = true;
    const saved = {
      accessToken: tokens.accessToken,
      ...(tokens.refreshToken ? { refreshToken: tokens.refreshToken } : {}),
      expiresAt: tokens.expiresAt,
      ...(tokens.scope ? { scope: tokens.scope } : {}),
      clientId,
      tokenEndpoint: meta.tokenEndpoint,
      ...(meta.revocationEndpoint ? { revocationEndpoint: meta.revocationEndpoint } : {}),
      resource: meta.resource,
      signedInAt: new Date().toISOString(),
    };
    await writeJsonFile(dataPath(host, AUTH_FILE), saved, 0o600);
    await cleanup();
    if (activeLogin?.state === state) activeLogin = null;
    finishResolve(saved);
  };

  const settleErr = async (message) => {
    if (settled) return;
    settled = true;
    await cleanup();
    if (activeLogin?.state === state) activeLogin = null;
    finishReject(new Error(message));
  };

  const completeWithCode = async (code, returnedState) => {
    if (returnedState !== state) throw new Error("OAuth state mismatch. Start login again.");
    if (!code) throw new Error("Callback URL has no authorization code.");
    if (exchanging) throw new Error("Authorization is already being completed.");
    exchanging = true;
    try {
      const tokens = await exchangeToken(host, meta.tokenEndpoint, {
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: verifier,
        resource: meta.resource,
      });
      await settleOk(tokens);
    } finally {
      exchanging = false;
    }
  };

  let authorizationUrl = "";

  server = createServer((req, res) => {
    let reqUrl;
    try {
      reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (reqUrl.pathname === "/start") {
      if (!authorizationUrl) {
        res.writeHead(503).end();
        return;
      }
      res.writeHead(302, { Location: authorizationUrl, "Cache-Control": "no-store", Connection: "close" });
      res.end();
      return;
    }
    if (reqUrl.pathname !== "/callback") {
      res.writeHead(404).end();
      return;
    }
    const err = reqUrl.searchParams.get("error_description") ?? reqUrl.searchParams.get("error");
    if (err) {
      res.writeHead(400, { "Content-Type": "text/html; charset=utf-8", Connection: "close" });
      res.end(htmlPage("Tripo Studio", "Sign-in cancelled", "Return to OhMyGame and try again.", false));
      void settleErr(`Tripo Studio sign-in failed: ${err}`);
      return;
    }
    const code = reqUrl.searchParams.get("code");
    const returnedState = reqUrl.searchParams.get("state");
    completeWithCode(code, returnedState).then(
      () => {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", Connection: "close" });
        res.end(htmlPage("Tripo Studio", "Signed in to Tripo Studio", "You can close this tab and return to OhMyGame.", true));
      },
      (cause) => {
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8", Connection: "close" });
        res.end(htmlPage("Tripo Studio", "Sign-in failed", "Return to OhMyGame for details and try again.", false));
        void settleErr(cause instanceof Error ? cause.message : String(cause));
      },
    );
  });

  const port = await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve(typeof addr === "object" && addr ? addr.port : 0);
    });
  });
  redirectUri = `http://127.0.0.1:${port}/callback`;
  const startUrl = `http://127.0.0.1:${port}/start`;

  try {
    host.progress("Registering OAuth client with Tripo Studio");
    clientId = await registerClient(host, meta.registrationEndpoint, redirectUri);
  } catch (cause) {
    await cleanup();
    throw cause;
  }

  const authUrl = new URL(meta.authorizationEndpoint);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", challenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("resource", meta.resource);
  if (meta.scope) authUrl.searchParams.set("scope", meta.scope);
  authorizationUrl = authUrl.toString();

  await writeJsonFile(
    dataPath(host, PENDING_FILE),
    { startUrl, authorizationUrl, redirectUri, startedAt: new Date().toISOString() },
    0o600,
  );

  activeLogin = {
    state,
    startUrl,
    authorizationUrl,
    redirectUri,
    complete: completeWithCode,
    cancel: (msg) => void settleErr(msg),
  };

  timeout = setTimeout(() => void settleErr("Sign-in timed out after 5 minutes. Try again."), LOGIN_TIMEOUT_MS);
  timeout.unref?.();

  const onAbort = () => void settleErr("Sign-in cancelled.");
  host.signal.addEventListener("abort", onAbort, { once: true });

  // Use the short loopback /start URL so OhMyGame's 300-char progress limit never truncates OAuth params.
  host.progress(`Open in your browser to sign in: ${startUrl}`);

  try {
    return await done;
  } finally {
    host.signal.removeEventListener("abort", onAbort);
  }
}

/** Completes an in-flight OAuth login manually from a pasted callback URL (for remote/headless browsers). */
export async function completeLogin(callbackUrl) {
  if (!activeLogin) {
    throw new Error("No active sign-in session. Start sign-in first in Settings → Plugins → Tripo Studio or `omg tripo-studio login`.");
  }
  let parsed;
  try {
    parsed = new URL(String(callbackUrl ?? "").trim());
  } catch {
    throw new Error("Paste the full callback URL from your browser's address bar (http://127.0.0.1:.../callback?code=...).");
  }
  const err = parsed.searchParams.get("error_description") ?? parsed.searchParams.get("error");
  if (err) throw new Error(`Tripo Studio sign-in failed: ${err}`);
  await activeLogin.complete(parsed.searchParams.get("code"), parsed.searchParams.get("state"));
}

/** Signs out: revokes tokens best-effort and clears persisted credentials. */
export async function logoutFlow(host) {
  if (activeLogin) {
    activeLogin.cancel("Signed out.");
    activeLogin = null;
  }
  const auth = await readAuth(host);
  if (auth?.revocationEndpoint && isSafeOAuthUrl(auth.revocationEndpoint)) {
    const token = auth.refreshToken ?? auth.accessToken;
    if (token) {
      await host
        .fetch(auth.revocationEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token, ...(auth.clientId ? { client_id: auth.clientId } : {}) }).toString(),
          timeoutMs: 8_000,
        })
        .catch(() => {});
    }
  }
  await rm(dataPath(host, AUTH_FILE), { force: true }).catch(() => {});
  await rm(dataPath(host, PENDING_FILE), { force: true }).catch(() => {});
}
