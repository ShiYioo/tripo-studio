// Streamable HTTP MCP client for Tripo Studio (`https://msapi.tripo3d.ai/mcp`):
// supports JSON & SSE responses, session tracking, single-retry 401 refresh, live tool schema discovery,
// and schema-adaptive argument mapping.
import { getAccessToken, resolveMcpUrl } from "./oauth.mjs";

const PROTOCOL_VERSION = "2025-11-25";
const CLIENT_INFO = { name: "ohmygame-tripo-studio", version: "0.1.0" };
const REQUEST_TIMEOUT_MS = 60_000;

const isRecord = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

function parseRpcMessage(raw, id) {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) return undefined;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed)) return undefined;
  if (id !== undefined && parsed.id !== id) return undefined;
  if (isRecord(parsed.error)) {
    const err = new Error(String(parsed.error.message ?? "MCP error"));
    err.rpcCode = parsed.error.code;
    return { error: err };
  }
  if ("result" in parsed) return { result: parsed.result };
  return undefined;
}

/** Extracts a JSON-RPC response matching `id` from either application/json or text/event-stream bodies. */
export function parseMcpResponse(body, id) {
  const direct = parseRpcMessage(body, id);
  if (direct) return direct;
  const normalized = body.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (const frame of normalized.split("\n\n")) {
    const data = frame
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""))
      .join("\n");
    const found = parseRpcMessage(data, id);
    if (found) return found;
  }
  return undefined;
}

/** Unwraps MCP `tools/call` output (preferring structuredContent, then JSON text blocks, then plain text). */
export function unwrapToolResult(result) {
  if (!isRecord(result)) return { data: result, text: result == null ? "" : String(result) };
  const textParts = Array.isArray(result.content)
    ? result.content.filter((item) => isRecord(item) && item.type === "text" && typeof item.text === "string").map((item) => item.text)
    : [];
  const joinedText = textParts.join("\n").trim();
  if (result.isError === true) {
    let msg = joinedText;
    if (!msg && isRecord(result.structuredContent)) {
      msg = String(result.structuredContent.message ?? result.structuredContent.error ?? JSON.stringify(result.structuredContent));
    }
    const err = new Error(msg || "Tripo Studio returned a tool error.");
    err.isMcpToolError = true;
    throw err;
  }
  if (isRecord(result.structuredContent)) {
    return { data: result.structuredContent, text: joinedText };
  }
  for (const part of textParts) {
    const trimmed = part.trim();
    if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
      try {
        return { data: JSON.parse(trimmed), text: joinedText };
      } catch {
        // Not valid JSON; continue.
      }
    }
  }
  return { data: { text: joinedText }, text: joinedText };
}

/**
 * Builds arguments matching a live MCP tool's `inputSchema.properties`.
 * `entries` is an array of `[candidateKeys[], value]`: the first key declared by the schema wins;
 * if the schema has no explicit properties, the first candidate key is used as fallback.
 */
export function adaptArguments(toolDef, entries) {
  const schema = isRecord(toolDef?.inputSchema) ? toolDef.inputSchema : undefined;
  const props = isRecord(schema?.properties) ? schema.properties : undefined;
  const strict = Boolean(props) && schema?.additionalProperties === false;
  const out = {};
  for (const [keys, value] of entries) {
    if (value === undefined) continue;
    const list = Array.isArray(keys) ? keys : [keys];
    if (props) {
      const hit = list.find((k) => k in props);
      if (hit) {
        out[hit] = value;
      } else if (!strict && list[0]) {
        out[list[0]] = value;
      }
    } else if (list[0]) {
      out[list[0]] = value;
    }
  }
  return out;
}

/** Resolves a value matching a schema property's enum (e.g. mapping "P2" to "P2-20260801" or "nexus_v2" if listed). */
export function matchSchemaEnum(toolDef, propKeys, preferred, matchers = []) {
  const props = isRecord(toolDef?.inputSchema?.properties) ? toolDef.inputSchema.properties : undefined;
  if (!props) return preferred;
  const key = (Array.isArray(propKeys) ? propKeys : [propKeys]).find((k) => k in props);
  if (!key) return preferred;
  const prop = props[key];
  const values = Array.isArray(prop?.enum)
    ? prop.enum
    : Array.isArray(prop?.anyOf)
      ? prop.anyOf.map((each) => each?.const).filter((v) => v !== undefined)
      : undefined;
  if (!values?.length) return preferred;
  if (values.includes(preferred)) return preferred;
  for (const matcher of matchers) {
    const found = values.find((v) => typeof v === "string" && matcher.test(v));
    if (found !== undefined) return found;
  }
  return preferred;
}

// Per-process session cache keyed by MCP URL so repeated calls reuse session + tools/list.
const sessions = new Map();

export function clearMcpCache() {
  sessions.clear();
}

export class TripoMcpClient {
  #host;
  #url;
  #sessionId;
  #protocolVersion = PROTOCOL_VERSION;
  #rpcId = 0;
  #tools = null;
  #initialized = false;

  constructor(host, url) {
    this.#host = host;
    this.#url = url;
  }

  static async connect(host) {
    const url = await resolveMcpUrl(host);
    let client = sessions.get(url);
    if (!client) {
      client = new TripoMcpClient(host, url);
      sessions.set(url, client);
    } else {
      client.#host = host;
    }
    return client;
  }

  async #postRpc(method, params, { notify = false, forceRefresh = false } = {}) {
    const token = await getAccessToken(this.#host, { forceRefresh });
    const id = notify ? undefined : ++this.#rpcId;
    const payload = notify ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id, method, params };
    const headers = {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(method !== "initialize" ? { "MCP-Protocol-Version": this.#protocolVersion } : {}),
      ...(this.#sessionId ? { "Mcp-Session-Id": this.#sessionId } : {}),
    };
    const response = await this.#host.fetch(this.#url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      timeoutMs: REQUEST_TIMEOUT_MS,
    });
    const nextSession = response.headers.get("mcp-session-id");
    if (nextSession) this.#sessionId = nextSession;

    if (response.status === 401 && !forceRefresh) {
      this.#initialized = false;
      this.#sessionId = undefined;
      return this.#postRpc(method, params, { notify, forceRefresh: true });
    }
    if (response.status === 404 && this.#sessionId && method !== "initialize") {
      // Server expired our MCP session; reset and retry cleanly once.
      this.#initialized = false;
      this.#sessionId = undefined;
      await this.ensureInitialized();
      return this.#postRpc(method, params, { notify, forceRefresh });
    }
    if (response.status === 401) {
      throw new Error("Tripo Studio rejected the OAuth token (HTTP 401). Sign in again in Settings → Plugins → Tripo Studio or run `omg tripo-studio login`.");
    }
    if (!response.ok) {
      const errText = (await response.text().catch(() => "")).slice(0, 320);
      if (response.status === 400 && method === "initialize" && /supported versions:\s*([^)\n]+)/i.test(errText)) {
        const supported = errText.match(/supported versions:\s*([^)\n]+)/i)?.[1]?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
        const picked = supported.find((v) => v !== this.#protocolVersion);
        if (picked) {
          this.#protocolVersion = picked;
          return this.#postRpc("initialize", { ...params, protocolVersion: picked }, { notify, forceRefresh });
        }
      }
      const err = new Error(`Tripo Studio MCP failed (HTTP ${response.status})${errText ? `: ${errText}` : ""}`);
      err.status = response.status;
      throw err;
    }
    if (notify) return undefined;
    const text = await response.text();
    const parsed = parseMcpResponse(text, id);
    if (!parsed) throw new Error(`Tripo Studio MCP returned an unreadable response for ${method}.`);
    if (parsed.error) throw parsed.error;
    return parsed.result;
  }

  async ensureInitialized() {
    if (this.#initialized) return;
    const result = await this.#postRpc("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: CLIENT_INFO,
    });
    if (typeof result?.protocolVersion === "string" && result.protocolVersion) {
      this.#protocolVersion = result.protocolVersion;
    }
    this.#initialized = true;
    await this.#postRpc("notifications/initialized", {}, { notify: true }).catch(() => {});
  }

  async listTools({ refresh = false } = {}) {
    await this.ensureInitialized();
    if (this.#tools && !refresh) return this.#tools;
    const tools = new Map();
    const seenCursors = new Set();
    let cursor;
    for (let page = 0; page < 10; page++) {
      const result = await this.#postRpc("tools/list", cursor ? { cursor } : {});
      if (!Array.isArray(result?.tools)) break;
      for (const tool of result.tools) {
        if (isRecord(tool) && typeof tool.name === "string" && tool.name) {
          tools.set(tool.name, tool);
        }
      }
      const next = typeof result.nextCursor === "string" && result.nextCursor ? result.nextCursor : undefined;
      if (!next || seenCursors.has(next)) break;
      seenCursors.add(next);
      cursor = next;
    }
    this.#tools = tools;
    return tools;
  }

  async findTool(exactNames, fallbackPattern) {
    const tools = await this.listTools();
    for (const name of exactNames) {
      if (tools.has(name)) return tools.get(name);
    }
    if (fallbackPattern) {
      for (const [name, def] of tools) {
        if (fallbackPattern.test(name)) return def;
      }
    }
    return undefined;
  }

  async callTool(toolNameOrDef, args = {}) {
    await this.ensureInitialized();
    const name = typeof toolNameOrDef === "string" ? toolNameOrDef : toolNameOrDef.name;
    const raw = await this.#postRpc("tools/call", { name, arguments: args });
    return unwrapToolResult(raw);
  }
}
