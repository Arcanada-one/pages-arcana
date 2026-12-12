import { execFile } from "node:child_process";
import readline from "node:readline";
import { executePagesMcpTool, PAGES_MCP_TOOLS, type PagesHttpClient } from "./tools.js";
import { SERVICE_NAME, SERVICE_VERSION } from "../src/version.js";

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export function createFetchPagesClient(options: {
  apiOrigin: string;
  getAccessToken: () => string | undefined | Promise<string | undefined>;
  fetchFn?: typeof fetch;
}): PagesHttpClient {
  const base = options.apiOrigin.replace(/\/+$/, "");
  const fetchFn = options.fetchFn ?? fetch;

  return {
    async request({ method, path, body }) {
      const headers: Record<string, string> = { accept: "application/json" };
      const token = await options.getAccessToken();
      if (token) headers.authorization = `Bearer ${token}`;
      if (body !== undefined) headers["content-type"] = "application/json";

      const resp = await fetchFn(`${base}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
      });
      const text = await resp.text();
      let json: unknown = text;
      try {
        json = JSON.parse(text);
      } catch {
        // leave plain text
      }
      return { status: resp.status, json };
    }
  };
}

/** Seconds left on a JWT, or 0 when it has no readable `exp`. */
export function jwtSecondsLeft(token: string, nowMs = Date.now()): number {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
    return typeof payload.exp === "number" ? payload.exp - Math.floor(nowMs / 1000) : 0;
  } catch {
    return 0;
  }
}

/**
 * Access tokens for pages-arcana live minutes, so a long agent session cannot
 * hold one in its environment. PAGES_TOKEN_COMMAND names a local command that
 * prints a fresh access token on stdout (for example `mcp/token-helper.ts
 * token`); the result is cached until 60 s before it expires. The token never
 * enters tool inputs or results.
 */
export function createTokenCommandSource(
  command: string,
  run: (command: string) => Promise<string> = runShell,
  now: () => number = Date.now
): () => Promise<string | undefined> {
  let cached: string | undefined;
  return async () => {
    if (cached && jwtSecondsLeft(cached, now()) > 60) return cached;
    const out = (await run(command)).trim();
    cached = out || undefined;
    return cached;
  };
}

function runShell(command: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("/bin/sh", ["-c", command], { timeout: 30_000 }, (err, stdout) =>
      err ? reject(new Error("PAGES_TOKEN_COMMAND failed")) : resolve(stdout)
    );
  });
}

export async function handleMcpJsonRpc(
  req: JsonRpcRequest,
  client: PagesHttpClient
): Promise<JsonRpcResponse | null> {
  const id = req.id ?? null;

  if (req.method === "notifications/initialized") {
    return null;
  }

  if (req.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        serverInfo: { name: `${SERVICE_NAME}-mcp`, version: SERVICE_VERSION },
        capabilities: { tools: {} }
      }
    };
  }

  if (req.method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        tools: PAGES_MCP_TOOLS.map((t) => ({
          name: t.name,
          description: `${t.description} [scope: ${t.requiredScope}]`,
          inputSchema: t.inputSchema
        }))
      }
    };
  }

  if (req.method === "tools/call") {
    const params = (req.params ?? {}) as { name?: string; arguments?: Record<string, unknown> };
    if (!params.name) {
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32602, message: "Missing tool name" }
      };
    }
    const exec = await executePagesMcpTool(params.name, params.arguments ?? {}, client);
    return {
      jsonrpc: "2.0",
      id,
      result: {
        isError: exec.isError,
        content: [{ type: "text", text: JSON.stringify(exec.content) }]
      }
    };
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${req.method}` }
  };
}

// Run stdio MCP loop only when executed directly
const isMain = process.argv[1]?.endsWith("server.ts") || process.argv[1]?.endsWith("server.js");
if (isMain) {
  const client = createFetchPagesClient({
    apiOrigin: process.env.API_ORIGIN ?? "http://127.0.0.1:3810",
    getAccessToken: process.env.PAGES_TOKEN_COMMAND
      ? createTokenCommandSource(process.env.PAGES_TOKEN_COMMAND)
      : () => process.env.PAGES_ACCESS_TOKEN
  });

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed) as JsonRpcRequest;
      const resp = await handleMcpJsonRpc(parsed, client);
      if (resp) {
        process.stdout.write(`${JSON.stringify(resp)}\n`);
      }
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: err instanceof Error ? err.message : "Parse error" }
        })}\n`
      );
    }
  });
}
