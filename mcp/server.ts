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
  getAccessToken: () => string | undefined;
  fetchFn?: typeof fetch;
}): PagesHttpClient {
  const base = options.apiOrigin.replace(/\/+$/, "");
  const fetchFn = options.fetchFn ?? fetch;

  return {
    async request({ method, path, body }) {
      const headers: Record<string, string> = { accept: "application/json" };
      const token = options.getAccessToken();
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
    getAccessToken: () => process.env.PAGES_ACCESS_TOKEN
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
