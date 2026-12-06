import crypto from "node:crypto";
import {
  executePagesMcpTool,
  PAGES_MCP_TOOLS,
  type McpToolDefinition,
  type PagesHttpClient
} from "./tools.js";

export interface CustodiumCapabilitySummary {
  operation_id: string;
  operation_version: string;
  contract_digest: string;
  required_scope: string;
  risk_class: string;
  description: string;
}

function digestOf(def: McpToolDefinition): string {
  const canonical = JSON.stringify({
    name: def.name,
    requiredScope: def.requiredScope,
    riskClass: def.riskClass,
    inputSchema: def.inputSchema
  });
  return `sha256:${crypto.createHash("sha256").update(canonical).digest("hex")}`;
}

/**
 * Custodium Code-Mode compatibility adapter exposing the exact three Custodium
 * discovery/execution primitives (custodium.search, custodium.describe, custodium.execute)
 * for Pages Arcana operations without exposing raw Auth Arcana credentials to callers.
 */
export class CustodiumPagesAdapter {
  private readonly byId = new Map<string, { def: McpToolDefinition; digest: string }>();

  constructor(private readonly client: PagesHttpClient) {
    for (const def of PAGES_MCP_TOOLS) {
      this.byId.set(def.name, { def, digest: digestOf(def) });
    }
  }

  search(query: string): CustodiumCapabilitySummary[] {
    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    const out: CustodiumCapabilitySummary[] = [];
    for (const { def, digest } of this.byId.values()) {
      const haystack = `${def.name} ${def.description} ${def.requiredScope}`.toLowerCase();
      if (terms.length === 0 || terms.every((t) => haystack.includes(t))) {
        out.push({
          operation_id: def.name,
          operation_version: "1",
          contract_digest: digest,
          required_scope: def.requiredScope,
          risk_class: def.riskClass,
          description: def.description
        });
      }
    }
    return out;
  }

  describe(operationId: string): {
    operation_id: string;
    operation_version: string;
    contract_digest: string;
    required_scope: string;
    risk_class: string;
    description: string;
    input_schema: Record<string, unknown>;
  } | null {
    const entry = this.byId.get(operationId);
    if (!entry) return null;
    return {
      operation_id: entry.def.name,
      operation_version: "1",
      contract_digest: entry.digest,
      required_scope: entry.def.requiredScope,
      risk_class: entry.def.riskClass,
      description: entry.def.description,
      input_schema: entry.def.inputSchema
    };
  }

  async execute(request: {
    operation_id: string;
    contract_digest: string;
    input: Record<string, unknown>;
  }): Promise<{ ok: boolean; operation_id: string; contract_digest: string; result: unknown }> {
    const entry = this.byId.get(request.operation_id);
    if (!entry) {
      return {
        ok: false,
        operation_id: request.operation_id,
        contract_digest: request.contract_digest,
        result: { error: "OPERATION_NOT_FOUND", message: `Unknown operation '${request.operation_id}'` }
      };
    }
    if (entry.digest !== request.contract_digest) {
      return {
        ok: false,
        operation_id: request.operation_id,
        contract_digest: entry.digest,
        result: {
          error: "CONTRACT_DIGEST_MISMATCH",
          message: "Caller contract_digest does not match current operation schema; call custodium.describe first"
        }
      };
    }
    const exec = await executePagesMcpTool(request.operation_id, request.input, this.client);
    return {
      ok: !exec.isError,
      operation_id: request.operation_id,
      contract_digest: entry.digest,
      result: exec.content
    };
  }
}
