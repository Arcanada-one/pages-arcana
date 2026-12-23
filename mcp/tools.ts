import { z } from "zod";

export interface McpToolDefinition {
  name: string;
  description: string;
  requiredScope: "none" | "pages:read" | "pages:write" | "pages:share";
  riskClass: "read" | "write_reversible" | "write_irreversible";
  inputSchema: Record<string, unknown>;
}

export const PAGES_MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "pages.components",
    description:
      "List curated first-party zero-JavaScript declarative HTML components supported by the Pages Arcana isolated renderer.",
    requiredScope: "none",
    riskClass: "read",
    inputSchema: { type: "object", additionalProperties: false, properties: {} }
  },
  {
    name: "pages.entitlement",
    description:
      "Inspect the caller's Auth Arcana publishing scopes, free-tier entitlement, pilot quota limits, and current active page count.",
    requiredScope: "pages:read",
    riskClass: "read",
    inputSchema: { type: "object", additionalProperties: false, properties: {} }
  },
  {
    name: "pages.create",
    description:
      "Create a new private-by-default static HTML/CSS page (dashboard, report, infographic, or prototype). User JavaScript is stripped on render.",
    requiredScope: "pages:write",
    riskClass: "write_reversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "html"],
      properties: {
        title: { type: "string", minLength: 1, maxLength: 160 },
        archetype: {
          type: "string",
          enum: ["dashboard", "report", "infographic", "prototype", "custom"],
          default: "custom"
        },
        html: { type: "string", description: "HTML fragment (pilot limit: 128 KiB, no JS)" },
        css: { type: "string", default: "", description: "Optional CSS (pilot limit: 64 KiB, no @import/url())" },
        ttlDays: { type: "integer", minimum: 1, maximum: 30 }
      }
    }
  },
  {
    name: "pages.update",
    description: "Update an existing page's title, HTML, CSS, archetype, or TTL.",
    requiredScope: "pages:write",
    riskClass: "write_reversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["pageId"],
      properties: {
        pageId: { type: "string", minLength: 1 },
        title: { type: "string", minLength: 1, maxLength: 160 },
        archetype: { type: "string", enum: ["dashboard", "report", "infographic", "prototype", "custom"] },
        html: { type: "string" },
        css: { type: "string" },
        ttlDays: { type: "integer", minimum: 1, maximum: 30 }
      }
    }
  },
  {
    name: "pages.upload_asset",
    description:
      "Upload a bounded raster image (PNG, JPEG, WebP, or GIF; max 8 images / 2 MiB total per page) to attach to a page via asset://<id> or assets/<filename>.",
    requiredScope: "pages:write",
    riskClass: "write_reversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["pageId", "filename", "contentBase64"],
      properties: {
        pageId: { type: "string", minLength: 1 },
        filename: { type: "string", minLength: 1, maxLength: 96 },
        mimeType: { type: "string", enum: ["image/png", "image/jpeg", "image/webp", "image/gif"] },
        contentBase64: { type: "string", minLength: 1 }
      }
    }
  },
  {
    name: "pages.share",
    description:
      "Toggle page visibility between 'private' and 'unlisted' (opaque link on isolated renderer origin). To issue the link again, send visibility 'unlisted' with rotateToken true: the old link and its image URLs stop working at once and the answer carries the new link.",
    requiredScope: "pages:share",
    riskClass: "write_reversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["pageId", "visibility"],
      properties: {
        pageId: { type: "string", minLength: 1 },
        visibility: { type: "string", enum: ["private", "unlisted"] },
        rotateToken: { type: "boolean", default: false },
        ttlDays: { type: "integer", minimum: 1, maximum: 30 }
      }
    }
  },
  {
    name: "pages.revoke",
    description:
      "Immediately revoke a page's unlisted link, return it to private visibility, invalidate all epoch-bound media URLs, and purge renderer cache.",
    requiredScope: "pages:share",
    riskClass: "write_reversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["pageId"],
      properties: {
        pageId: { type: "string", minLength: 1 }
      }
    }
  },
  {
    name: "pages.list",
    description: "List active pages owned by the authenticated Auth Arcana account.",
    requiredScope: "pages:read",
    riskClass: "read",
    inputSchema: { type: "object", additionalProperties: false, properties: {} }
  },
  {
    name: "pages.get",
    description: "Retrieve metadata, revision, assets, and links for a single owned page.",
    requiredScope: "pages:read",
    riskClass: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["pageId"],
      properties: {
        pageId: { type: "string", minLength: 1 }
      }
    }
  },
  {
    name: "pages.delete",
    description: "Permanently delete a page, remove its raster blobs, and purge renderer cache.",
    requiredScope: "pages:write",
    riskClass: "write_irreversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["pageId"],
      properties: {
        pageId: { type: "string", minLength: 1 }
      }
    }
  }
];

export interface PagesHttpClient {
  request(input: {
    method: "GET" | "POST" | "PUT" | "DELETE";
    path: string;
    body?: unknown;
  }): Promise<{ status: number; json: unknown }>;
}

const PageIdInput = z.object({ pageId: z.string().min(1) });

export async function executePagesMcpTool(
  toolName: string,
  args: Record<string, unknown>,
  client: PagesHttpClient
): Promise<{ isError: boolean; content: unknown }> {
  // Defense-in-depth: never accept raw credentials or authorization overrides in tool input
  if ("authorization" in args || "token" in args || "apiKey" in args) {
    return {
      isError: true,
      content: {
        error: "CREDENTIAL_IN_INPUT_FORBIDDEN",
        message: "Credentials must come from trusted Auth Arcana / Custodium transport context, never tool arguments"
      }
    };
  }

  let res: { status: number; json: unknown };

  switch (toolName) {
    case "pages.components":
      res = await client.request({ method: "GET", path: "/api/v1/components" });
      break;
    case "pages.entitlement":
      res = await client.request({ method: "GET", path: "/api/v1/entitlement" });
      break;
    case "pages.list":
      res = await client.request({ method: "GET", path: "/api/v1/pages" });
      break;
    case "pages.get": {
      const { pageId } = PageIdInput.parse(args);
      res = await client.request({ method: "GET", path: `/api/v1/pages/${encodeURIComponent(pageId)}` });
      break;
    }
    case "pages.create":
      res = await client.request({ method: "POST", path: "/api/v1/pages", body: args });
      break;
    case "pages.update": {
      const { pageId, ...rest } = args as { pageId: string; [k: string]: unknown };
      PageIdInput.parse({ pageId });
      res = await client.request({
        method: "PUT",
        path: `/api/v1/pages/${encodeURIComponent(pageId)}`,
        body: rest
      });
      break;
    }
    case "pages.upload_asset": {
      const { pageId, ...rest } = args as { pageId: string; [k: string]: unknown };
      PageIdInput.parse({ pageId });
      res = await client.request({
        method: "POST",
        path: `/api/v1/pages/${encodeURIComponent(pageId)}/assets`,
        body: rest
      });
      break;
    }
    case "pages.share": {
      const { pageId, ...rest } = args as { pageId: string; [k: string]: unknown };
      PageIdInput.parse({ pageId });
      res = await client.request({
        method: "POST",
        path: `/api/v1/pages/${encodeURIComponent(pageId)}/share`,
        body: rest
      });
      break;
    }
    case "pages.revoke": {
      const { pageId } = PageIdInput.parse(args);
      res = await client.request({
        method: "POST",
        path: `/api/v1/pages/${encodeURIComponent(pageId)}/revoke`,
        body: {}
      });
      break;
    }
    case "pages.delete": {
      const { pageId } = PageIdInput.parse(args);
      res = await client.request({
        method: "DELETE",
        path: `/api/v1/pages/${encodeURIComponent(pageId)}`
      });
      break;
    }
    default:
      return {
        isError: true,
        content: { error: "UNKNOWN_TOOL", message: `Unknown tool: ${toolName}` }
      };
  }

  return {
    isError: res.status >= 400,
    content: res.json
  };
}
